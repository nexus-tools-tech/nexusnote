import { streamText } from 'ai';
import { getLogger, journalError, errorFields } from '@nexus-note/logger';
import type { AgentEvent } from '../agent/types';
import type { AiPreferences } from '../types';
import { buildConfiguredLanguageModel } from '../provider';
import type { ProviderKeys } from '../keyring';
import type { ChatMessage } from './types';
import { isToolCallsFinish } from './agent-message';

const EMPTY_KEYS: ProviderKeys = {
  openai: null,
  anthropic: null,
  google: null,
  xai: null,
  cerebras: null,
  groq: null,
  deepseek: null,
  mistral: null,
  openrouter: null,
  'openai-compatible': null,
  lmstudio: null,
  ollama: null,
};

const log = getLogger('AI:DirectTransport');

export async function* streamChatDirect(
  modelId: string,
  prefs: AiPreferences,
  messages: ChatMessage[],
  system: string | undefined,
  signal?: AbortSignal,
  sampling?: { maxTokens?: number; temperature?: number },
): AsyncGenerator<string> {
  const t0 = performance.now();
  log.info('Direct stream starting', {
    modelId,
    messageCount: messages.length,
    maxTokens: sampling?.maxTokens,
    temperature: sampling?.temperature,
  });
  try {
    const model = await buildConfiguredLanguageModel(modelId, EMPTY_KEYS, prefs);
    const result = streamText({
      model,
      system,
      messages: messages.map((m) => ({
        role: m.role === 'system' ? 'user' : m.role,
        content: m.content,
      })),
      abortSignal: signal,
      maxOutputTokens: sampling?.maxTokens,
      temperature: sampling?.temperature,
    });

    for await (const chunk of result.textStream) {
      if (signal?.aborted) break;
      if (chunk) yield chunk;
    }
    log.info('Direct stream completed', {
      modelId,
      durationMs: Math.round(performance.now() - t0),
    });
  } catch (err) {
    log.error('Direct stream failed', {
      modelId,
      ...errorFields(err),
      durationMs: Math.round(performance.now() - t0),
    });
    journalError('ai.chat.failed', {
      modelId,
      ...errorFields(err),
    });
    throw err;
  }
}

export interface DirectAgentStepResult {
  events: AgentEvent[];
  messages: ChatMessage[];
  done: boolean;
}

/** Single-step local agent loop using Vercel AI SDK tools (streaming). */
export async function* streamAgentDirectStepEvents(params: {
  modelId: string;
  prefs: AiPreferences;
  system: string;
  messages: ChatMessage[];
  tools: Record<string, unknown>;
  signal?: AbortSignal;
}): AsyncGenerator<AgentEvent, DirectAgentStepResult> {
  const t0 = performance.now();
  log.info('Direct agent step starting', { modelId: params.modelId });
  try {
    const model = await buildConfiguredLanguageModel(params.modelId, EMPTY_KEYS, params.prefs);

    const result = streamText({
      model,
      system: params.system,
      messages: params.messages.map((m) => ({
        role: m.role === 'system' ? 'user' : m.role,
        content: m.content,
      })),
      tools: params.tools as Parameters<typeof streamText>[0]['tools'],
      abortSignal: params.signal,
    });

    let hadToolCalls = false;

    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        yield { type: 'text-delta', text: part.text };
      } else if (part.type === 'tool-call') {
        hadToolCalls = true;
        yield {
          type: 'tool-call',
          stepId: crypto.randomUUID?.() ?? `tc-${Date.now()}`,
          toolName: part.toolName,
          args: part.input,
        };
      } else if (part.type === 'tool-result') {
        const output =
          typeof part.output === 'string' ? part.output : JSON.stringify(part.output);
        yield {
          type: 'tool-result',
          stepId: crypto.randomUUID?.() ?? `tr-${Date.now()}`,
          output,
          truncated: output.includes('...[truncated'),
        };
      }
    }

    const finishReason = await result.finishReason;
    yield {
      type: 'step-finish',
      stepNumber: 0,
      finishReason: finishReason ?? undefined,
    };

    const response = await result.response;
    const messages: ChatMessage[] = [
      ...params.messages,
      ...response.messages.map((m) => ({
        role: m.role as ChatMessage['role'],
        content:
          typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      })),
    ];

    log.info('Direct agent step completed', {
      modelId: params.modelId,
      durationMs: Math.round(performance.now() - t0),
      hadToolCalls,
    });

    return {
      events: [],
      messages,
      done: !hadToolCalls && !isToolCallsFinish(finishReason ?? ''),
    };
  } catch (err) {
    log.error('Direct agent step failed', {
      modelId: params.modelId,
      ...errorFields(err),
      durationMs: Math.round(performance.now() - t0),
    });
    journalError('ai.chat.failed', {
      modelId: params.modelId,
      ...errorFields(err),
    });
    throw err;
  }
}
