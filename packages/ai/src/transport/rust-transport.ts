import { getLogger, journalError, errorFields } from '@nexus-note/logger';
import { resolveChatConfig } from '../resolve-chat';
import type { AiPreferences } from '../types';
import type { AiStreamEventPayload, ChatMessage } from './types';

const log = getLogger('AI:RustTransport');

function newStreamId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `stream-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function getIpc() {
  const { invoke } = await import('@nexus-note/ipc');
  return invoke;
}

async function isTauriRuntime(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  return !!(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
}

export async function* streamChatViaRust(
  modelId: string,
  prefs: AiPreferences,
  messages: ChatMessage[],
  system: string | undefined,
  signal?: AbortSignal,
  sampling?: { maxTokens?: number; temperature?: number },
): AsyncGenerator<string> {
  const config = resolveChatConfig(modelId, prefs);
  const streamId = newStreamId();
  const t0 = performance.now();
  log.info('AI stream starting', {
    streamId,
    provider: config.provider,
    model: config.apiModelId,
    messageCount: messages.length,
  });

  if (!(await isTauriRuntime())) {
    throw new Error('ai:rustProxyUnavailable');
  }

  const { Channel, invoke } = await import('@tauri-apps/api/core');
  const invokeFn = await getIpc();

  const queue: AiStreamEventPayload[] = [];
  let wake: (() => void) | null = null;
  let finished = false;
  let streamError: string | null = null;
  let streamFailureFields: Record<string, unknown> | null = null;

  const notify = () => {
    wake?.();
    wake = null;
  };

  const waitForEvent = (): Promise<void> =>
    new Promise((resolve) => {
      if (queue.length > 0 || finished) {
        resolve();
        return;
      }
      wake = resolve;
    });

  const channel = new Channel<AiStreamEventPayload>();
  channel.onmessage = (event: AiStreamEventPayload) => {
    queue.push(event);
    if (event.kind === 'done' || event.kind === 'error') {
      finished = true;
      if (event.kind === 'error') {
        streamError = event.text;
        streamFailureFields = errorFields(
          event.text ? new Error(event.text) : new Error('ai:streamRead'),
        );
      }
    }
    notify();
  };

  const onAbort = () => {
    log.info('AI stream cancelled', { streamId, provider: config.provider });
    void invokeFn('ai_stream_cancel', { streamId }).catch((e: unknown) => {
      log.warn('Failed to cancel stream', { streamId, ...errorFields(e) });
    });
    finished = true;
    notify();
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  const invokePromise = invoke('ai_stream_chat', {
    request: {
      streamId,
      provider: config.provider,
      model: config.apiModelId,
      system: system ?? null,
      messages,
      keyAccount: config.keyAccount ?? null,
      baseUrl: config.baseURL ?? null,
      maxTokens: sampling?.maxTokens ?? null,
      temperature: sampling?.temperature ?? null,
    },
    onEvent: channel,
  }).catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    log.error('AI stream invoke failed', {
      streamId,
      provider: config.provider,
      model: config.apiModelId,
      ...errorFields(e),
    });
    streamError = msg;
    streamFailureFields = errorFields(e);
    finished = true;
    notify();
  });

  try {
    while (!finished || queue.length > 0) {
      if (signal?.aborted) break;
      if (queue.length === 0) {
        await waitForEvent();
      }
      while (queue.length > 0) {
        const event = queue.shift()!;
        if (event.kind === 'chunk' && event.text) {
          yield event.text;
        } else if (event.kind === 'error') {
          log.error('AI stream error event', {
            streamId,
            provider: config.provider,
            ...errorFields(event.text ? new Error(event.text) : new Error('ai:streamRead')),
          });
          journalError('ai.chat.failed', {
            streamId,
            provider: config.provider,
            ...errorFields(event.text ? new Error(event.text) : new Error('ai:streamRead')),
          });
          throw new Error(event.text || 'ai:streamRead');
        }
      }
    }

    await invokePromise;
    if (streamError && !signal?.aborted) {
      journalError('ai.chat.failed', {
        streamId,
        provider: config.provider,
        ...(streamFailureFields ?? errorFields(streamError)),
      });
      throw new Error(streamError);
    }
    log.info('AI stream completed', {
      streamId,
      provider: config.provider,
      durationMs: Math.round(performance.now() - t0),
    });
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
