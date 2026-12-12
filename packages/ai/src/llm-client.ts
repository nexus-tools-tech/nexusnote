/**
 * Unified LLM client — routes chat to platform, direct (local), or Rust transport.
 */

import { resolveChatConfig } from './resolve-chat';
import type { AiPreferences } from './types';
import { getLogger } from '@nexus-note/logger';
import { streamChatDirect } from './transport/direct-transport';
import { streamChatViaRust } from './transport/rust-transport';
import {
  streamChatViaPlatform,
  waitForCloudRoutingDecision,
  getPlatformBlockedReason,
  isRecoverablePlatformFailure,
} from './platform-bridge';
import type { StreamChatRequest } from './transport/types';

const log = getLogger('LlmClient');

export async function* streamChat(
  request: StreamChatRequest,
  prefs: AiPreferences,
): AsyncGenerator<string> {
  const routing = await waitForCloudRoutingDecision(request, prefs);
  if (routing === 'platform') {
    log.info('Chat transport selected', { transport: 'platform', modelId: request.modelId });
    try {
      yield* streamChatViaPlatform(request, prefs);
      return;
    } catch (err) {
      if (request.signal?.aborted) return;
      if (!isRecoverablePlatformFailure(err)) throw err;
      log.warn('Platform LLM failed, trying local transport', {
        modelId: request.modelId,
        error: err instanceof Error ? err.message : String(err),
      });
      try {
        yield* streamViaLocal(request, prefs);
        return;
      } catch (localErr) {
        log.warn('Local LLM fallback unavailable', {
          modelId: request.modelId,
          error: localErr instanceof Error ? localErr.message : String(localErr),
        });
        throw err;
      }
    }
  }

  // routing is 'local' (e.g. platform quota exhausted or local-only model)
  try {
    yield* streamViaLocal(request, prefs);
  } catch (localErr) {
    // If local LLM failed (e.g. no BYOK key) and platform had a quota-blocked reason,
    // surface the platform quota exhaustion error so the user gets prompted to login/purchase.
    const blockedReason = await getPlatformBlockedReason(request, prefs);
    if (blockedReason) {
      log.warn('Local LLM unavailable and platform quota blocked', {
        modelId: request.modelId,
        blockedReason,
        localError: localErr instanceof Error ? localErr.message : String(localErr),
      });
      throw new Error(blockedReason);
    }
    throw localErr;
  }
}

async function* streamViaLocal(
  request: StreamChatRequest,
  prefs: AiPreferences,
): AsyncGenerator<string> {
  const config = resolveChatConfig(request.modelId, prefs);
  const transportName = config.useDirect ? 'direct' : 'rust';
  log.info('Chat transport selected', { transport: transportName, modelId: request.modelId });
  const transport = config.useDirect ? streamChatDirect : streamChatViaRust;

  yield* transport(request.modelId, prefs, request.messages, request.system, request.signal, {
    maxTokens: request.maxTokens,
    temperature: request.temperature,
  });
}

export async function collectChatText(
  request: StreamChatRequest,
  prefs: AiPreferences,
): Promise<string> {
  let text = '';
  for await (const chunk of streamChat(request, prefs)) {
    text += chunk;
  }
  return text;
}

export { resolveChatConfig, shouldUseDirectTransport } from './resolve-chat';
export type {
  ChatMessage,
  StreamChatRequest,
  ResolvedChatConfig,
  AiStreamEventPayload,
} from './transport/types';
