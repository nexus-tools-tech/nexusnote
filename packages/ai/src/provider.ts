/**
 * LLM provider factory — builds Vercel AI SDK LanguageModel instances
 * from NexusNote preferences and keyring state.
 *
 * Adapted from Terax's agent.ts buildLanguageModel pattern.
 */

import type { LanguageModel } from 'ai';
import { getLogger, errorFields } from '@nexus-note/logger';
import {
  endpointIdFromCompatModel,
  getProvider,
  isCompatModelId,
  providerNeedsKey,
  resolveModel,
  type ProviderId,
} from './config';
import type { ProviderKeys, ProviderKeyPresence } from './keyring';
import type { AiPreferences } from './types';

const log = getLogger('AI:Provider');

/** Registry model id → provider API model id (when they differ). */
const API_MODEL_IDS: Partial<Record<string, string>> = {
  'deepseek-v4-pro': 'deepseek-chat',
  'deepseek-v4-flash': 'deepseek-chat',
  'deepseek-reasoner': 'deepseek-reasoner',
  'gpt-5.4-mini': 'gpt-4o-mini',
  'gpt-5.4-nano': 'gpt-4o-mini',
  'gpt-4.1-mini': 'gpt-4o-mini',
  'claude-sonnet-4-6': 'claude-sonnet-4-20250514',
  'claude-haiku-4-5': 'claude-3-5-haiku-20241022',
  'claude-opus-4-8': 'claude-opus-4-20250514',
  'gemini-3.5-flash': 'gemini-2.0-flash',
  'gemini-3.1-pro-preview': 'gemini-2.5-pro-preview-03-25',
  'gemini-2.5-pro': 'gemini-2.5-pro',
};

export function resolveApiModelId(modelId: string): string {
  return API_MODEL_IDS[modelId] ?? modelId;
}

export type BuildModelOptions = {
  lmstudioBaseURL?: string;
  ollamaBaseURL?: string;
  openaiCompatibleBaseURL?: string;
};

const modelCache = new Map<string, LanguageModel>();

export async function buildLanguageModel(
  provider: ProviderId,
  keys: ProviderKeys,
  resolvedModelId: string,
  options: BuildModelOptions = {},
  customEndpointKey?: string | null,
): Promise<LanguageModel> {
  if (providerNeedsKey(provider) && !keys[provider]) {
    throw new Error(`ai:noApiKey:${provider}`);
  }

  const key = keys[provider] ?? '';
  const lmstudioURL = options.lmstudioBaseURL ?? getProvider('lmstudio').defaultBaseURL!;
  const ollamaURL = options.ollamaBaseURL ?? getProvider('ollama').defaultBaseURL!;
  const compatURL = options.openaiCompatibleBaseURL ?? '';
  const epKey = customEndpointKey ?? '';
  const cacheKey = `${provider}|${key}|${epKey}|${resolvedModelId}|${lmstudioURL}|${ollamaURL}|${compatURL}`;
  const hit = modelCache.get(cacheKey);
  if (hit) return hit;

  let built: LanguageModel;
  switch (provider) {
    case 'openai': {
      const { createOpenAI } = await import('@ai-sdk/openai');
      built = createOpenAI({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'anthropic': {
      const { createAnthropic } = await import('@ai-sdk/anthropic');
      built = createAnthropic({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'google': {
      const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
      built = createGoogleGenerativeAI({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'xai': {
      const { createXai } = await import('@ai-sdk/xai');
      built = createXai({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'cerebras': {
      const { createCerebras } = await import('@ai-sdk/cerebras');
      built = createCerebras({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'groq': {
      const { createGroq } = await import('@ai-sdk/groq');
      built = createGroq({ apiKey: key })(resolvedModelId);
      break;
    }
    case 'deepseek': {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'deepseek',
        baseURL: 'https://api.deepseek.com',
        apiKey: key,
      })(resolvedModelId);
      break;
    }
    case 'mistral': {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'mistral',
        baseURL: 'https://api.mistral.ai/v1',
        apiKey: key,
      })(resolvedModelId);
      break;
    }
    case 'openrouter': {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'openrouter',
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: key || 'sk-or-placeholder',
        headers: {
          'HTTP-Referer': 'https://nexusnote.app',
          'X-Title': 'NexusNote',
        },
      })(resolvedModelId);
      break;
    }
    case 'openai-compatible': {
      if (!compatURL) {
        throw new Error('ai:noBaseUrl');
      }
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'openai-compatible',
        baseURL: compatURL,
        apiKey: epKey || key || undefined,
      })(resolvedModelId);
      break;
    }
    case 'lmstudio': {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'lmstudio',
        baseURL: lmstudioURL,
      })(resolvedModelId);
      break;
    }
    case 'ollama': {
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      built = createOpenAICompatible({
        name: 'ollama',
        baseURL: ollamaURL,
      })(resolvedModelId);
      break;
    }
    default: {
      const _exhaustive: never = provider;
      throw new Error(`ai:unsupportedProvider:${_exhaustive as ProviderId}`);
    }
  }

  modelCache.set(cacheKey, built);
  return built;
}

export function buildConfiguredLanguageModel(
  modelId: string,
  keys: ProviderKeys,
  prefs: AiPreferences,
): Promise<LanguageModel> {
  if (isCompatModelId(modelId)) {
    const eid = endpointIdFromCompatModel(modelId);
    const ep = prefs.customEndpoints.find((e) => e.id === eid);
    if (!ep) throw new Error(`ai:customEndpointNotFound:${eid}`);
    if (!ep.modelId.trim()) {
      throw new Error(`ai:noModelId:${ep.name}`);
    }
    return buildLanguageModel(
      'openai-compatible',
      keys,
      ep.modelId.trim(),
      { openaiCompatibleBaseURL: ep.baseURL },
      keys['openai-compatible'],
    );
  }

  const m = resolveModel(modelId as Parameters<typeof resolveModel>[0]);
  let resolvedId = resolveApiModelId(m.id);

  if (m.id === 'lmstudio-local') {
    const custom = prefs.providerModelIds.lmstudio?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:LM Studio');
    }
    resolvedId = custom;
  } else if (m.id === 'ollama-local') {
    const custom = prefs.providerModelIds.ollama?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:Ollama');
    }
    resolvedId = custom;
  } else if (m.id === 'openai-compatible-custom') {
    const custom = prefs.providerModelIds['openai-compatible']?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:OpenAI-Compatible');
    }
    resolvedId = custom;
  } else if (m.id === 'openrouter-custom') {
    const custom = prefs.providerModelIds.openrouter?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:OpenRouter');
    }
    resolvedId = custom;
  }

  return buildLanguageModel(m.provider, keys, resolvedId, {
    lmstudioBaseURL: prefs.providerBaseURLs.lmstudio,
    ollamaBaseURL: prefs.providerBaseURLs.ollama,
    openaiCompatibleBaseURL: prefs.providerBaseURLs['openai-compatible'],
  });
}

export function isModelReady(
  modelId: string,
  keyPresence: ProviderKeyPresence,
  prefs: AiPreferences,
  options?: { platformLlmAvailable?: boolean },
): boolean {
  try {
    if (isCompatModelId(modelId)) {
      const eid = endpointIdFromCompatModel(modelId);
      const ep = prefs.customEndpoints.find((e) => e.id === eid);
      return !!ep?.modelId.trim() && !!ep.baseURL.trim();
    }
    const m = resolveModel(modelId as Parameters<typeof resolveModel>[0]);
    if (
      options?.platformLlmAvailable === true &&
      m.provider === 'deepseek' &&
      !m.id.endsWith('-custom') &&
      !m.id.endsWith('-local')
    ) {
      return true;
    }
    if (providerNeedsKey(m.provider) && !keyPresence[m.provider]) {
      return false;
    }
    if (m.id === 'lmstudio-local' && !prefs.providerModelIds.lmstudio?.trim()) return false;
    if (m.id === 'ollama-local' && !prefs.providerModelIds.ollama?.trim()) return false;
    if (m.id === 'openai-compatible-custom') {
      if (!prefs.providerBaseURLs['openai-compatible']?.trim()) return false;
      if (!prefs.providerModelIds['openai-compatible']?.trim()) return false;
    }
    if (m.id === 'openrouter-custom' && !prefs.providerModelIds.openrouter?.trim()) return false;
    return prefs.enabledProviders.includes(m.provider);
  } catch (err) {
    log.warn('Model readiness check failed', {
      modelId,
      ...errorFields(err),
    });
    return false;
  }
}
