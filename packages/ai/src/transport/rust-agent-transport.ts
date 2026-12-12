import type { PermissionGate } from '../agent/permission-gate';
import type { AgentConfig, AgentEvent, AgentToolDefinition, ToolExecuteContext } from '../agent/types';
import { isWriteToolResult, resolveWriteDiffPreview } from '../agent/write-preview';
import { compactToolResult } from '../agent/context-compactor';
import { getLogger, journalError, errorFields } from '@nexus-note/logger';
import type { AiPreferences } from '../types';
import { resolveChatConfig } from '../resolve-chat';
import {
  type AgentChatMessage,
  isToolCallsFinish,
  toOpenAiMessages,
} from './agent-message';
import { parseToolCallArgs } from './json-repair';

const log = getLogger('AI:RustAgentTransport');

/** Abort if no stream events arrive within this window. */
const STREAM_STALL_MS = 120_000;

export interface RustAgentStepResult {
  events: AgentEvent[];
  messages: AgentChatMessage[];
  done: boolean;
  usage?: { promptTokens?: number; completionTokens?: number };
}

function newStreamId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `stream-${Date.now()}`;
}

type PendingToolCall = { id: string; name: string; args: string };

export async function* executeToolCallEvents(params: {
  call: { id: string; name: string; args: string };
  tools: AgentToolDefinition[];
  ctx: ToolExecuteContext;
  permissionGate: PermissionGate;
  config: AgentConfig;
  events: AgentEvent[];
  recentCalls: string[];
}): AsyncGenerator<AgentEvent, { toolMessage?: AgentChatMessage; error?: string }> {
  const { call, tools, ctx, permissionGate, config, events, recentCalls } = params;
  const def = tools.find((t) => t.name === call.name);
  if (!def) {
    return { error: `Unknown tool: ${call.name}` };
  }

  const { args, error: parseError } = parseToolCallArgs(call.name, call.args || '{}');
  if (parseError) {
    const errorMsg = `Failed to parse arguments for ${call.name}: ${parseError}. The output was likely truncated due to model output token limits. Please output smaller sections or write files in parts.`;
    yield { type: 'tool-step-end', stepId: call.id, status: 'error', error: errorMsg };
    return {
      toolMessage: {
        role: 'tool',
        content: `Error: ${errorMsg}`,
        toolCallId: call.id,
      },
    };
  }

  const pattern =
    'path' in args
      ? String(args.path)
      : 'filePath' in args
        ? String(args.filePath)
        : 'file_path' in args
          ? String(args.file_path)
          : '*';
  const perm =
    def.risk === 'write'
      ? 'write'
      : def.risk === 'shell'
        ? 'shell'
        : def.risk === 'task'
          ? 'task'
          : 'read';

  const stepId = call.id;
  yield {
    type: 'tool-step-start',
    step: { id: stepId, toolName: call.name, label: call.name, status: 'running' },
  };

  let diff: string | undefined;
  if (def.risk === 'write') {
    diff = await resolveWriteDiffPreview(def.name, args, ctx);
  }

  const granted = await permissionGate.check(
    perm,
    pattern,
    `${call.name}: ${pattern}`,
    config.shellEnabled,
    diff,
    diff ? { preview: diff } : undefined,
  );
  if (!granted) {
    yield { type: 'tool-step-end', stepId, status: 'error', error: `Permission denied for ${call.name}` };
    return {
      toolMessage: {
        role: 'tool',
        content: `Error: Permission denied for ${call.name}`,
        toolCallId: call.id,
      },
    };
  }

  const doomKey = `${call.name}:${call.args}`;
  recentCalls.push(doomKey);
  if (recentCalls.length > 3) recentCalls.shift();
  if (recentCalls.length === 3 && recentCalls.every((k) => k === doomKey)) {
    const doomOk = await permissionGate.check(
      'doom_loop',
      call.name,
      `Repeated identical call: ${call.name}`,
      config.shellEnabled,
    );
    if (!doomOk) {
      const message = 'Doom loop detected';
      yield { type: 'tool-step-end', stepId, status: 'error', error: message };
      return {
        toolMessage: {
          role: 'tool',
          content: `Error: ${message}`,
          toolCallId: call.id,
        },
      };
    }
  }

  events.push({
    type: 'tool-call',
    stepId: call.id,
    toolName: call.name,
    args,
  });

  try {
    const output = await def.execute(args, ctx);
    const compact =
      def.name === 'read_file' ||
      def.name === 'write_file' ||
      def.name === 'edit_file' ||
      def.name === 'apply_patch'
        ? output
        : compactToolResult(output);
    events.push({ type: 'tool-result', stepId, output: compact });
    yield { type: 'tool-step-end', stepId, status: 'ok', output: compact };
    if (isWriteToolResult(compact)) {
      yield { type: 'step-finish', stepNumber: 0, finishReason: 'write' };
    }
    return {
      toolMessage: {
        role: 'tool',
        content: compact,
        toolCallId: call.id,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error('Tool execution failed', {
      toolName: call.name,
      stepId,
      ...errorFields(err),
    });
    yield { type: 'tool-step-end', stepId, status: 'error', error: message };
    return {
      toolMessage: {
        role: 'tool',
        content: `Error: ${message}`,
        toolCallId: call.id,
      },
    };
  }
}

export async function* runRustAgentStepEvents(params: {
  modelId: string;
  prefs: AiPreferences;
  system: string;
  messages: AgentChatMessage[];
  tools: AgentToolDefinition[];
  ctx: ToolExecuteContext;
  permissionGate: PermissionGate;
  config: AgentConfig;
  signal?: AbortSignal;
  recentCalls: string[];
}): AsyncGenerator<AgentEvent, RustAgentStepResult> {
  const config = resolveChatConfig(params.modelId, params.prefs);
  const events: AgentEvent[] = [];
  const textParts: string[] = [];

  const toolSchemas = params.tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const apiMessages = toOpenAiMessages(params.messages);

  if (
    typeof window === 'undefined' ||
    !(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  ) {
    throw new Error('Cloud agent requires Tauri runtime');
  }

  const { Channel, invoke } = await import('@tauri-apps/api/core');

  type AgentEventPayload = { kind: string; text: string };

  const queue: AgentEventPayload[] = [];
  let finished = false;
  let streamError: string | null = null;
  let wake: (() => void) | null = null;
  let lastEventAt = performance.now();

  const notify = () => {
    lastEventAt = performance.now();
    wake?.();
    wake = null;
  };

  const waitForEvent = (stallMs: number): Promise<'event' | 'stall' | 'abort'> =>
    new Promise((resolve) => {
      if (params.signal?.aborted) {
        resolve('abort');
        return;
      }
      if (queue.length > 0 || finished) {
        resolve('event');
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        resolve('abort');
      };
      const timer = setTimeout(() => resolve('stall'), stallMs);
      params.signal?.addEventListener('abort', onAbort, { once: true });
      wake = () => {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
        resolve('event');
      };
    });

  const channel = new Channel<AgentEventPayload>();
  channel.onmessage = (event: AgentEventPayload) => {
    queue.push(event);
    if (event.kind === 'done' || event.kind === 'error') {
      finished = true;
      if (event.kind === 'error') streamError = event.text;
    }
    notify();
  };

  const streamId = newStreamId();
  const t0 = performance.now();
  log.info('Agent stream starting', {
    streamId,
    provider: config.provider,
    model: config.apiModelId,
    toolCount: params.tools.length,
  });

  const abortHandler = () => {
    log.info('Agent stream cancelled', { streamId, provider: config.provider });
    void invoke('ai_agent_cancel', { streamId }).catch((e: unknown) => {
      log.warn('Failed to cancel agent stream', {
        streamId,
        ...errorFields(e),
      });
    });
  };
  params.signal?.addEventListener('abort', abortHandler);

  try {
    const invokePromise = invoke('ai_agent_chat', {
      request: {
        streamId,
        provider: config.provider,
        model: config.apiModelId,
        system: params.system,
        messages: apiMessages,
        tools: toolSchemas,
        toolChoice: null,
        keyAccount: config.keyAccount,
        baseUrl: config.baseURL ?? null,
      },
      onEvent: channel,
    }).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('Agent stream invoke failed', {
        streamId,
        provider: config.provider,
        model: config.apiModelId,
        ...errorFields(err),
      });
      streamError = msg;
      finished = true;
      notify();
    });

    const toolCalls: PendingToolCall[] = [];
    let currentTool: PendingToolCall | null = null;
    let finishReason = '';

    while (!finished || queue.length > 0) {
      if (params.signal?.aborted) break;
      if (queue.length === 0) {
        const stallMs = Math.max(1000, STREAM_STALL_MS - (performance.now() - lastEventAt));
        const waitResult = await waitForEvent(stallMs);
        if (waitResult === 'abort') break;
        if (waitResult === 'stall') {
          log.error('Agent stream stalled', {
            streamId,
            provider: config.provider,
            stallMs: STREAM_STALL_MS,
          });
          journalError('ai.chat.stalled', {
            streamId,
            provider: config.provider,
            stallMs: STREAM_STALL_MS,
          });
          void invoke('ai_agent_cancel', { streamId }).catch(() => undefined);
          throw new Error('ai:streamTimeout');
        }
        continue;
      }
      const event = queue.shift()!;
      if (event.kind === 'chunk') {
        textParts.push(event.text);
        yield { type: 'text-delta', text: event.text };
      } else if (event.kind === 'tool_call_start') {
        try {
          const parsed = JSON.parse(event.text) as { id?: string; name?: string };
          const id = parsed.id ?? newStreamId();
          if (currentTool != null && currentTool.id === id) {
            if (parsed.name) currentTool.name = parsed.name;
          } else {
            if (currentTool) toolCalls.push(currentTool);
            currentTool = {
              id,
              name: parsed.name ?? '',
              args: '',
            };
          }
        } catch (err) {
          log.warn('Failed to parse tool_call_start event', {
            streamId,
            ...errorFields(err),
          });
          if (currentTool) toolCalls.push(currentTool);
          currentTool = { id: newStreamId(), name: event.text, args: '' };
        }
      } else if (event.kind === 'tool_call_delta' && currentTool) {
        currentTool.args += event.text;
      } else if (event.kind === 'tool_call_end') {
        if (currentTool) {
          toolCalls.push(currentTool);
          currentTool = null;
        }
      } else if (event.kind === 'finish') {
        finishReason = event.text;
        if (currentTool) {
          toolCalls.push(currentTool);
          currentTool = null;
        }
      }
    }

    await invokePromise;

    if (params.signal?.aborted) {
      log.info('Agent stream aborted before tool execution', { streamId });
      return {
        events,
        messages: params.messages,
        done: true,
      };
    }

    if (currentTool) {
      toolCalls.push(currentTool);
      currentTool = null;
    }

    if (streamError) {
      const err = new Error(streamError);
      log.error('Agent stream error', {
        streamId,
        provider: config.provider,
        ...errorFields(err),
      });
      journalError('ai.chat.failed', {
        streamId,
        provider: config.provider,
        ...errorFields(err),
      });
      throw err;
    }

    log.debug('Agent stream tool calls flushed', {
      streamId,
      toolCallCount: toolCalls.length,
      finishReason,
    });

    const assistantText = textParts.join('');
    const newMessages: AgentChatMessage[] = [...params.messages];

    if (toolCalls.length === 0) {
      if (assistantText) {
        newMessages.push({ role: 'assistant', content: assistantText });
      }
      return {
        events,
        messages: newMessages,
        done: !isToolCallsFinish(finishReason),
      };
    }

    const toolCallRefs = toolCalls.map((call) => ({
      id: call.id,
      name: call.name,
      arguments: call.args,
    }));

    newMessages.push({
      role: 'assistant',
      content: assistantText,
      toolCalls: toolCallRefs,
    });

    for (const call of toolCalls) {
      const toolGen = executeToolCallEvents({
        call,
        tools: params.tools,
        ctx: params.ctx,
        permissionGate: params.permissionGate,
        config: params.config,
        events,
        recentCalls: params.recentCalls,
      });
      let toolResult: Awaited<ReturnType<typeof toolGen.next>>['value'] | undefined;
      while (true) {
        const next = await toolGen.next();
        if (next.done) {
          toolResult = next.value;
          break;
        }
        yield next.value;
      }
      if (toolResult?.toolMessage) {
        newMessages.push(toolResult.toolMessage);
      } else if (toolResult?.error) {
        newMessages.push({
          role: 'tool',
          content: `Error: ${toolResult.error}`,
          toolCallId: call.id,
        });
      }
    }

    return {
      events,
      messages: newMessages,
      done: false,
    };
  } finally {
    params.signal?.removeEventListener('abort', abortHandler);
    if (!streamError && !params.signal?.aborted) {
      log.info('Agent stream step completed', {
        streamId,
        provider: config.provider,
        durationMs: Math.round(performance.now() - t0),
      });
    }
  }
}

/** @deprecated Use runRustAgentStepEvents for real-time streaming */
export async function runRustAgentStep(
  params: Parameters<typeof runRustAgentStepEvents>[0] & {
    emit: (event: AgentEvent) => void;
  },
): Promise<RustAgentStepResult> {
  const gen = runRustAgentStepEvents(params);
  let next = await gen.next();
  while (!next.done) {
    params.emit(next.value);
    next = await gen.next();
  }
  return next.value;
}
