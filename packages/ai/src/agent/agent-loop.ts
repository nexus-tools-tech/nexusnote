import { jsonSchema, streamText, tool } from 'ai';
import { getLogger, errorFields } from '@nexus-note/logger';

import { compactHistory, compactToolResult, pruneAgentMessages } from './context-compactor';
import type { PermissionGate } from './permission-gate';
import { systemPromptForRole } from './prompts/system';
import { detectTargetLanguage } from '../intel/language-detector';
import { createBuiltinTools, getToolsForRole } from './tool-registry';
import type {
  AgentConfig,
  AgentEvent,
  AgentRequest,
  AgentRole,
  PermissionReply,
  ToolExecuteContext,
} from './types';
import { isWriteToolResult, resolveWriteDiffPreview } from './write-preview';
import type { AiPreferences } from '../types';
import type { WorkbenchSnapshot } from '../intel/types';
import { syncWorkspaceRoot } from './workspace-context';
import { resolveChatConfig } from '../resolve-chat';
import { runRustAgentStepEvents } from '../transport/rust-agent-transport';
import type { AgentChatMessage } from '../transport/agent-message';
import type { ChatMessage } from '../transport/types';
import { streamAgentDirectStepEvents } from '../transport/direct-transport';
import {
  waitForCloudRoutingDecision,
  isRecoverablePlatformFailure,
  getPlatformBlockedReason,
  runPlatformAgentStepEvents,
} from '../platform-bridge';

const log = getLogger('AI:AgentLoop');

const permissionReplies = new Map<string, (reply: PermissionReply) => void>();

export function replyAgentPermission(id: string, reply: PermissionReply): boolean {
  const resolve = permissionReplies.get(id);
  if (!resolve) return false;
  resolve(reply);
  permissionReplies.delete(id);
  return true;
}

function waitForPermission(id: string): Promise<PermissionReply> {
  return new Promise((resolve) => {
    permissionReplies.set(id, resolve);
  });
}

function newId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function toAgentMessages(history: ChatMessage[]): AgentChatMessage[] {
  return history.map((m) => ({
    role: m.role === 'system' ? 'system' : m.role,
    content: m.content,
  }));
}

export async function* runAgentLoop(params: {
  request: AgentRequest;
  snapshot: WorkbenchSnapshot;
  prefs: AiPreferences;
  history: ChatMessage[];
  modelId: string;
  config: AgentConfig;
  permissionGate: PermissionGate;
}): AsyncGenerator<AgentEvent> {
  const { request, snapshot, prefs, history, modelId, config, permissionGate } = params;
  const sessionId = request.sessionId ?? newId();
  const role: AgentRole = request.role ?? config.role;
  const workspaceRoot = snapshot.workspace?.rootPath ?? snapshot.workspaceRoot;

  await syncWorkspaceRoot(workspaceRoot);
  yield { type: 'agent-started', role, sessionId };

  const buffered: AgentEvent[] = [];
  const emit = (event: AgentEvent) => {
    buffered.push(event);
  };

  const allTools = createBuiltinTools();
  const roleTools = getToolsForRole(role, allTools);
  const recentCalls: string[] = [];

  const ctx: ToolExecuteContext = {
    workspaceRoot,
    sessionId,
    shellEnabled: config.shellEnabled,
    askPermission: async (input) => {
      const id = newId();
      emit({ type: 'permission-request', request: { id, ...input } });
      return waitForPermission(id);
    },
    onAgentEvent: emit,
  };

  const wrapToolExecute = (def: (typeof roleTools)[number]) =>
    async (args: Record<string, unknown>) => {
      const pattern =
        typeof args === 'object' && args && 'path' in args ? String(args.path) : '*';
      const perm =
        def.risk === 'write'
          ? 'write'
          : def.risk === 'shell'
            ? 'shell'
            : def.risk === 'task'
              ? 'task'
              : 'read';

      let diff: string | undefined;
      if (def.risk === 'write') {
        diff = await resolveWriteDiffPreview(def.name, args, ctx);
      }

      const granted = await permissionGate.check(
        perm,
        pattern,
        `${def.name}: ${pattern}`,
        config.shellEnabled,
        diff,
        diff ? { preview: diff } : undefined,
      );
      if (!granted) throw new Error(`Permission denied for ${def.name}`);

      const key = `${def.name}:${JSON.stringify(args)}`;
      recentCalls.push(key);
      if (recentCalls.length > 3) recentCalls.shift();
      if (recentCalls.length === 3 && recentCalls.every((k) => k === key)) {
        const doomOk = await permissionGate.check(
          'doom_loop',
          def.name,
          `Repeated identical call: ${def.name}`,
          config.shellEnabled,
        );
        if (!doomOk) throw new Error('Doom loop detected');
      }

      const stepId = newId();
      emit({
        type: 'tool-step-start',
        step: { id: stepId, toolName: def.name, label: def.name, status: 'running' },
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
        emit({ type: 'tool-step-end', stepId, status: 'ok', output: compact });
        if (def.name === 'submit_plan') {
          emit({ type: 'plan-ready', plan: compact });
        }
        if (isWriteToolResult(compact)) {
          emit({ type: 'step-finish', stepNumber: 0, finishReason: 'write' });
        }
        return compact;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.error('Tool execution failed', {
          toolName: def.name,
          stepId,
          ...errorFields(err),
        });
        emit({ type: 'tool-step-end', stepId, status: 'error', error: message });
        return `Error: ${message}`;
      }
    };

  const aiTools: Record<string, ReturnType<typeof tool>> = {};
  const defineTool = tool as (opts: {
    description: string;
    inputSchema: ReturnType<typeof jsonSchema>;
    execute: (args: Record<string, unknown>) => Promise<string>;
  }) => ReturnType<typeof tool>;
  for (const def of roleTools) {
    aiTools[def.name] = defineTool({
      description: def.description,
      inputSchema: jsonSchema(def.parameters as Record<string, unknown>),
      execute: wrapToolExecute(def),
    });
  }

  const langDecision = detectTargetLanguage(request.userText, prefs?.languagePreference);

  let userContent = request.userText.trim();
  if (langDecision.lang === 'en') {
    userContent +=
      '\n\n[Language requirement: Output your entire response, all explanations, and all tool confirmations strictly in English. Do NOT output Chinese.]';
  } else if (langDecision.lang === 'zh' && langDecision.explicit) {
    userContent += '\n\n[语言要求：请全程严格使用简体中文输出全部说明与内容。]';
  } else if (langDecision.lang === 'ja' && langDecision.explicit) {
    userContent += '\n\n[言語指示：日本語で回答してください。]';
  }

  if (snapshot.attachedContexts && snapshot.attachedContexts.length > 0) {
    const formattedAttachments = snapshot.attachedContexts
      .map((c) => {
        const label = c.type === 'folder' ? 'Directory' : 'File';
        const ref = c.relativePath ? `${c.relativePath} (${c.path})` : c.path;
        if (c.content) {
          return '### ' + label + ': ' + ref + '\n```\n' + c.content + '\n```';
        }
        return '### ' + label + ': ' + ref;
      })
      .join('\n\n');

    userContent += '\n\n[Attached Context]\nThe user attached the following files/folders from the workspace:\n\n' + formattedAttachments;
  }

  if (snapshot.document?.text) {
    const doc = snapshot.document;
    const maxDirectDocChars = 32_000;
    const docSlice = doc.text.slice(0, maxDirectDocChars);
    const isTruncated = doc.text.length > maxDirectDocChars || doc.truncated;
    const truncationNote = isTruncated
      ? `\n\n[Note: Document is large (${doc.text.length} chars). Only first ${maxDirectDocChars} chars provided above. Use read_file with offset/limit to read more sections if needed.]`
      : '';
    userContent += `\n\n[Current Document Context: ${doc.path} (${doc.fileName})]\n\`\`\`\n${docSlice}\n\`\`\`${truncationNote}`;
  }

  let messages: ChatMessage[] = compactHistory([
    ...history,
    { role: 'user', content: userContent },
  ]);
  let agentMessages: AgentChatMessage[] = toAgentMessages(messages);

  if (messages.length < history.length + 1) {
    emit({
      type: 'context-truncated',
      truncated: true,
    });
  }

  const system = systemPromptForRole(
    role,
    workspaceRoot,
    snapshot.document?.path,
    prefs?.languagePreference,
    langDecision.instruction,
  );
  const chatConfig = resolveChatConfig(modelId, prefs);
  const platformRequest = {
    modelId,
    messages,
    system,
    signal: request.signal,
  };
  let usePlatform = (await waitForCloudRoutingDecision(platformRequest, prefs)) === 'platform';

  let consecutiveReadSteps = 0;
  const READ_SEARCH_TOOLS = new Set(['read_file', 'list_dir', 'search_workspace', 'grep_content']);

  for (let step = 0; step < config.maxSteps; step++) {
    // OpenCode-style compaction: prune older tool outputs to protect token budget and avoid credit reserve rejection
    agentMessages = pruneAgentMessages(agentMessages);

    if (step === config.maxSteps - 1 && config.maxSteps > 1) {
      const finalNotice = `[System Reminder: This is your FINAL step (${config.maxSteps}/${config.maxSteps}). Do NOT call any tools. Summarize what has been done and provide your complete response to the user.]`;
      agentMessages.push({ role: 'user', content: finalNotice });
      messages.push({ role: 'user', content: finalNotice });
    }
    if (usePlatform) {
      const platformGen = runPlatformAgentStepEvents({
        modelId,
        prefs,
        system,
        messages: agentMessages,
        tools: roleTools,
        ctx,
        permissionGate,
        config,
        signal: request.signal,
        recentCalls,
      });

      let stepResult: Awaited<ReturnType<typeof platformGen.next>>['value'] | undefined;
      try {
        while (true) {
          while (buffered.length) {
            yield buffered.shift()!;
          }
          const next = await platformGen.next();
          if (next.done) {
            stepResult = next.value;
            break;
          }
          yield next.value;
        }
      } catch (err) {
        if (request.signal?.aborted) throw err;
        if (step === 0 && isRecoverablePlatformFailure(err)) {
          log.warn('Platform agent failed on step 0, falling back to local transport', {
            modelId,
            error: err instanceof Error ? err.message : String(err),
          });
          usePlatform = false;
          step--;
          continue;
        }
        throw err;
      }

      while (buffered.length) {
        yield buffered.shift()!;
      }

      if (stepResult?.done) {
        yield { type: 'done', steps: step + 1, usage: stepResult.usage };
        return;
      }

      agentMessages = stepResult?.messages ?? agentMessages;
      messages = agentMessages
        .filter((m) => m.role === 'user' || (m.role === 'assistant' && !m.toolCalls?.length))
        .map((m) => ({
          role: m.role === 'system' ? 'user' : (m.role as ChatMessage['role']),
          content: m.content,
        }));

      const lastAssistant = [...agentMessages].reverse().find((m) => m.role === 'assistant');
      const toolCalls = lastAssistant?.toolCalls ?? [];
      if (toolCalls.length > 0 && toolCalls.every((c) => READ_SEARCH_TOOLS.has(c.name))) {
        consecutiveReadSteps++;
        if (consecutiveReadSteps >= 3) {
          agentMessages.push({
            role: 'user',
            content:
              '[System Reminder: You have gathered sufficient information across multiple read/search steps. Do NOT call any more search/read tools. Synthesize all findings now and output your complete, comprehensive response to the user.]',
          });
          consecutiveReadSteps = 0;
        }
      } else {
        consecutiveReadSteps = 0;
      }
    } else if (chatConfig.useDirect) {
      const directGen = streamAgentDirectStepEvents({
        modelId,
        prefs,
        system,
        messages,
        tools: aiTools,
        signal: request.signal,
      });

      let stepResult: Awaited<ReturnType<typeof directGen.next>>['value'] | undefined;
      while (true) {
        while (buffered.length) {
          yield buffered.shift()!;
        }
        const next = await directGen.next();
        if (next.done) {
          stepResult = next.value;
          break;
        }
        yield next.value;
      }

      while (buffered.length) {
        yield buffered.shift()!;
      }

      if (stepResult?.done) {
        yield { type: 'done', steps: step + 1 };
        return;
      }

      messages = stepResult?.messages ?? messages;
    } else {
      const rustGen = runRustAgentStepEvents({
        modelId,
        prefs,
        system,
        messages: agentMessages,
        tools: roleTools,
        ctx,
        permissionGate,
        config,
        signal: request.signal,
        recentCalls,
      });

      let stepResult: Awaited<ReturnType<typeof rustGen.next>>['value'] | undefined;
      try {
        while (true) {
          while (buffered.length) {
            yield buffered.shift()!;
          }
          const next = await rustGen.next();
          if (next.done) {
            stepResult = next.value;
            break;
          }
          yield next.value;
        }
      } catch (localErr) {
        const blockedReason = await getPlatformBlockedReason(platformRequest, prefs);
        if (blockedReason) {
          log.warn('Agent local transport failed and platform quota blocked', {
            modelId,
            blockedReason,
            error: localErr instanceof Error ? localErr.message : String(localErr),
          });
          throw new Error(blockedReason);
        }
        throw localErr;
      }

      while (buffered.length) {
        yield buffered.shift()!;
      }

      if (stepResult?.done) {
        yield { type: 'done', steps: step + 1, usage: stepResult.usage };
        return;
      }

      agentMessages = stepResult?.messages ?? agentMessages;
      messages = agentMessages
        .filter((m) => m.role === 'user' || (m.role === 'assistant' && !m.toolCalls?.length))
        .map((m) => ({
          role: m.role === 'system' ? 'user' : (m.role as ChatMessage['role']),
          content: m.content,
        }));

      const lastAssistant = [...agentMessages].reverse().find((m) => m.role === 'assistant');
      const toolCalls = lastAssistant?.toolCalls ?? [];
      if (toolCalls.length > 0 && toolCalls.every((c) => READ_SEARCH_TOOLS.has(c.name))) {
        consecutiveReadSteps++;
        if (consecutiveReadSteps >= 3) {
          agentMessages.push({
            role: 'user',
            content:
              '[System Reminder: You have gathered sufficient information across multiple read/search steps. Do NOT call any more search/read tools. Synthesize all findings now and output your complete, comprehensive response to the user.]',
          });
          consecutiveReadSteps = 0;
        }
      } else {
        consecutiveReadSteps = 0;
      }
    }

    if (step === config.maxSteps - 2 && config.maxSteps > 2) {
      const nearLimitNotice = `[System Reminder: You are nearing the execution step limit (${step + 1}/${config.maxSteps}). Finish pending tool tasks in the next step and prepare to summarize.]`;
      agentMessages.push({ role: 'user', content: nearLimitNotice });
      messages.push({ role: 'user', content: nearLimitNotice });
    }
  }

  log.warn('Agent reached maximum steps', { maxSteps: config.maxSteps, sessionId, role });
  yield { type: 'error', message: `Agent reached maximum steps (${config.maxSteps})` };
}
