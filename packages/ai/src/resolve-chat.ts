import {
  endpointIdFromCompatModel,
  getProvider,
  isCompatModelId,
  resolveModel,
  type ProviderId,
} from './config';
import { resolveApiModelId } from './provider';
import type { AiPreferences } from './types';
import type { ResolvedChatConfig } from './transport/types';

/** Local providers stream directly from the WebView. */
export function shouldUseDirectTransport(provider: ProviderId): boolean {
  return provider === 'lmstudio' || provider === 'ollama';
}

export function resolveChatConfig(modelId: string, prefs: AiPreferences): ResolvedChatConfig {
  if (isCompatModelId(modelId)) {
    const eid = endpointIdFromCompatModel(modelId);
    const ep = prefs.customEndpoints.find((e) => e.id === eid);
    if (!ep) throw new Error(`ai:customEndpointNotFound:${eid}`);
    if (!ep.modelId.trim()) {
      throw new Error(`ai:noModelId:${ep.name}`);
    }
    if (!ep.baseURL.trim()) {
      throw new Error('ai:noBaseUrl');
    }
    return {
      provider: 'openai-compatible',
      apiModelId: ep.modelId.trim(),
      baseURL: ep.baseURL.trim(),
      keyAccount: getProvider('openai-compatible').keyringAccount || undefined,
      useDirect: false,
    };
  }

  const m = resolveModel(modelId as Parameters<typeof resolveModel>[0]);
  let apiModelId = resolveApiModelId(m.id);

  if (m.id === 'lmstudio-local') {
    const custom = prefs.providerModelIds.lmstudio?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:LM Studio');
    }
    apiModelId = custom;
  } else if (m.id === 'ollama-local') {
    const custom = prefs.providerModelIds.ollama?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:Ollama');
    }
    apiModelId = custom;
  } else if (m.id === 'openai-compatible-custom') {
    const custom = prefs.providerModelIds['openai-compatible']?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:OpenAI-Compatible');
    }
    apiModelId = custom;
  } else if (m.id === 'openrouter-custom') {
    const custom = prefs.providerModelIds.openrouter?.trim();
    if (!custom) {
      throw new Error('ai:noModelId:OpenRouter');
    }
    apiModelId = custom;
  }

  const providerInfo = getProvider(m.provider);
  let baseURL: string | undefined;

  if (m.provider === 'lmstudio') {
    baseURL = prefs.providerBaseURLs.lmstudio ?? providerInfo.defaultBaseURL;
  } else if (m.provider === 'ollama') {
    baseURL = prefs.providerBaseURLs.ollama ?? providerInfo.defaultBaseURL;
  } else if (m.provider === 'openai-compatible') {
    baseURL = prefs.providerBaseURLs['openai-compatible'];
  }

  return {
    provider: m.provider,
    apiModelId,
    baseURL: baseURL?.trim() || undefined,
    keyAccount: providerInfo.keyringAccount || undefined,
    useDirect: shouldUseDirectTransport(m.provider),
  };
}
