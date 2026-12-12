import { describe, expect, it, beforeEach } from 'vitest';
import {
  setPlatformLlmHandler,
  clearPlatformLlmHandler,
  isRecoverablePlatformFailure,
} from '../../packages/ai/src/platform-bridge';
import { streamChat } from '../../packages/ai/src/llm-client';
import { DEFAULT_AI_PREFERENCES } from '../../packages/ai/src/types';

describe('llm-client routing & recoverable errors', () => {
  beforeEach(() => {
    clearPlatformLlmHandler();
  });

  it('detects all platform quota exhausted codes as recoverable', () => {
    expect(isRecoverablePlatformFailure(new Error('INSUFFICIENT_CREDITS'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('ANONYMOUS_DAILY_QUOTA_EXHAUSTED'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('FREE_DAILY_QUOTA_EXHAUSTED'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('ANONYMOUS_DAYS_EXHAUSTED'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('REGISTERED_FREE_DAYS_EXHAUSTED'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('LOGIN_REQUIRED_FOR_LLM'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('SUBSCRIPTION_REQUIRED'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('insufficient balance'))).toBe(true);
    expect(isRecoverablePlatformFailure(new Error('provider_insufficient_balance'))).toBe(true);

    // Non-quota errors should not be recoverable
    expect(isRecoverablePlatformFailure(new Error('Internal server error 500'))).toBe(false);
  });

  it('surfaces platform quota blocked reason when local LLM is missing API key', async () => {
    setPlatformLlmHandler({
      shouldUse: () => false, // Platform blocked
      getBlockedReason: () => 'ANONYMOUS_DAILY_QUOTA_EXHAUSTED',
      stream: async function* () {
        yield 'platform';
      },
    });

    const gen = streamChat(
      {
        modelId: 'deepseek-chat',
        messages: [{ role: 'user', content: 'hello' }],
      },
      DEFAULT_AI_PREFERENCES,
    );

    // Since there's no Tauri runtime / no local API key, local stream throws,
    // and llm-client should surface the platform quota exhaustion error!
    await expect(async () => {
      for await (const _ of gen) {
        // consume
      }
    }).rejects.toThrow('ANONYMOUS_DAILY_QUOTA_EXHAUSTED');
  });

  it('routes to platform and yields text when platform is available', async () => {
    setPlatformLlmHandler({
      shouldUse: () => true,
      getBlockedReason: () => null,
      stream: async function* () {
        yield 'Hello from platform!';
      },
    });

    const chunks: string[] = [];
    for await (const chunk of streamChat(
      {
        modelId: 'deepseek-chat',
        messages: [{ role: 'user', content: 'hello' }],
      },
      DEFAULT_AI_PREFERENCES,
    )) {
      chunks.push(chunk);
    }

    expect(chunks.join('')).toBe('Hello from platform!');
  });
});
