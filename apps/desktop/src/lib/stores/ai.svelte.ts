/**
 * AI preferences store — lives in the desktop app so Svelte 5 runes compile correctly.
 */

import { getLogger, journalInfo, errorFields } from '@nexus-note/logger'
import {
  DEFAULT_MODEL_ID,
  KEYLESS_PROVIDERS,
  MODELS,
  resolveModel,
  getAllKeyPresence,
  hasProviderKey as checkProviderKey,
  providerNeedsKey,
  setKey as keyringSetKey,
  clearKey as keyringClearKey,
  type CustomEndpoint,
  type ProviderId,
  type ModelId,
  type ProviderKeyPresence,
  type AiPreferences,
} from '@nexus-note/ai';
import hostExtension from '@nexus-note/host-extension';

const log = getLogger('AI:Store');

const STORAGE_KEY = 'nexusnote-ai-preferences';

const defaults: AiPreferences = {
  selectedModelId: DEFAULT_MODEL_ID,
  enabledProviders: [],
  providerBaseURLs: {},
  providerModelIds: {},
  customEndpoints: [],
  recentModelIds: [],
  favoriteModelIds: [],
  agentDefaultRole: 'editor',
  agentMaxSteps: 50,
  agentShellEnabled: false,
  agentPermissionRules: [],
  ghostCompletion: true,
  completionLength: 'medium',
  completionTone: '',
  bannedWords: '',
  chatHistoryEnabled: true,
  languagePreference: 'auto',
};

function loadPreferences(): AiPreferences {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed.agentMaxSteps === 25) {
        parsed.agentMaxSteps = 50;
      }
      return { ...defaults, ...parsed };
    }
  } catch (e) {
    log.warn('Failed to parse stored AI preferences, using defaults', {
      ...errorFields(e),
    });
  }
  return { ...defaults };
}

function persistPreferences(p: AiPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch (e) {
    log.warn('Failed to persist AI preferences', { ...errorFields(e) });
  }
}

let prefs = $state<AiPreferences>(loadPreferences());
let keyPresence = $state<ProviderKeyPresence | null>(null);
let initInflight: Promise<void> | null = null;

export async function initAiStore(): Promise<void> {
  if (initInflight) return initInflight;
  initInflight = getAllKeyPresence(true)
    .then((presence) => {
      keyPresence = presence;
    })
    .finally(() => {
      initInflight = null;
    });
  return initInflight;
}

export function getAiPreferences(): AiPreferences {
  return prefs;
}

export function getKeyPresence(): ProviderKeyPresence | null {
  return keyPresence;
}

/** @deprecated Use getKeyPresence — keys are not exposed to the frontend. */
export function getProviderKeys(): ProviderKeyPresence | null {
  return keyPresence;
}

export function hasProviderKey(provider: ProviderId): boolean {
  if (KEYLESS_PROVIDERS.includes(provider)) return true;
  if (!keyPresence) return false;
  return checkProviderKey(keyPresence, provider);
}

export function isProviderEnabled(provider: ProviderId): boolean {
  return prefs.enabledProviders.includes(provider);
}

export function isPlatformLlmActive(): boolean {
  return hostExtension.isPlatformLlmActive();
}

export function getAvailableModels(): boolean {
  if (isPlatformLlmActive()) return true;
  if (prefs.enabledProviders.length === 0) return false;
  for (const provider of prefs.enabledProviders) {
    if (providerNeedsKey(provider)) {
      if (keyPresence && checkProviderKey(keyPresence, provider)) return true;
    } else {
      if (provider === 'lmstudio' && prefs.providerModelIds.lmstudio?.trim()) return true;
      if (provider === 'ollama' && prefs.providerModelIds.ollama?.trim()) return true;
      if (
        provider === 'openai-compatible' &&
        prefs.providerBaseURLs['openai-compatible']?.trim() &&
        prefs.providerModelIds['openai-compatible']?.trim()
      ) {
        return true;
      }
      if (
        provider === 'openrouter' &&
        (prefs.providerModelIds.openrouter?.trim() ||
          (keyPresence && checkProviderKey(keyPresence, provider)))
      ) {
        return true;
      }
    }
  }
  return false;
}

export function getProviderBaseURL(provider: ProviderId): string {
  return prefs.providerBaseURLs[provider] ?? '';
}

export function getProviderModelId(provider: ProviderId): string {
  return prefs.providerModelIds[provider] ?? '';
}

export function setSelectedModelId(id: string): void {
  prefs = { ...prefs, selectedModelId: id };
  persistPreferences(prefs);
  pushRecentModel(id);
  journalInfo('ai.model.select', { modelId: id });
}

export function enableProvider(provider: ProviderId): void {
  if (prefs.enabledProviders.includes(provider)) return;
  const newEnabled = [...prefs.enabledProviders, provider];
  let selectedModelId = prefs.selectedModelId;
  try {
    const current = resolveModel(selectedModelId as ModelId);
    if (!newEnabled.includes(current.provider)) {
      const fallback = MODELS.find((m) => m.provider === provider);
      if (fallback) selectedModelId = fallback.id;
    }
  } catch {
    const fallback = MODELS.find((m) => m.provider === provider);
    if (fallback) selectedModelId = fallback.id;
  }
  prefs = { ...prefs, enabledProviders: newEnabled, selectedModelId };
  persistPreferences(prefs);
  journalInfo('ai.provider.toggle', { provider, enabled: true });
}

export function disableProvider(provider: ProviderId): void {
  const remaining = prefs.enabledProviders.filter((p) => p !== provider);
  let selectedModelId = prefs.selectedModelId;
  try {
    const current = resolveModel(selectedModelId as ModelId);
    if (!remaining.includes(current.provider)) {
      const fallback =
        MODELS.find(
          (m) =>
            remaining.includes(m.provider) && !m.id.endsWith('-custom') && !m.id.endsWith('-local'),
        ) ?? MODELS.find((m) => remaining.includes(m.provider));
      if (fallback) selectedModelId = fallback.id;
    }
  } catch {
    const fallback = MODELS.find((m) => remaining.includes(m.provider));
    if (fallback) selectedModelId = fallback.id;
  }
  prefs = {
    ...prefs,
    enabledProviders: remaining,
    selectedModelId,
  };
  persistPreferences(prefs);
  journalInfo('ai.provider.toggle', { provider, enabled: false });
}

export function setProviderBaseURL(provider: ProviderId, url: string): void {
  prefs = {
    ...prefs,
    providerBaseURLs: { ...prefs.providerBaseURLs, [provider]: url },
  };
  persistPreferences(prefs);
}

export function setProviderModelId(provider: ProviderId, modelId: string): void {
  prefs = {
    ...prefs,
    providerModelIds: { ...prefs.providerModelIds, [provider]: modelId },
  };
  persistPreferences(prefs);
}

export function setCustomEndpoints(endpoints: CustomEndpoint[]): void {
  prefs = { ...prefs, customEndpoints: endpoints };
  persistPreferences(prefs);
}

export function updateAiPreferences(patch: Partial<AiPreferences>): void {
  prefs = { ...prefs, ...patch };
  persistPreferences(prefs);
}

export async function updateProviderKey(provider: ProviderId, key: string): Promise<void> {
  await keyringSetKey(provider, key);
  keyPresence = await getAllKeyPresence();
  journalInfo('ai.key.update', { provider, action: 'set' });
}

export async function removeProviderKey(provider: ProviderId): Promise<void> {
  await keyringClearKey(provider);
  keyPresence = await getAllKeyPresence();
  journalInfo('ai.key.update', { provider, action: 'clear' });
}

export async function refreshKeyPresence(): Promise<void> {
  keyPresence = await getAllKeyPresence(true);
}

const RECENT_MAX = 10;

function pushRecentModel(modelId: string): void {
  const filtered = prefs.recentModelIds.filter((id) => id !== modelId);
  prefs = {
    ...prefs,
    recentModelIds: [modelId, ...filtered].slice(0, RECENT_MAX),
  };
  persistPreferences(prefs);
}

export function toggleFavoriteModel(modelId: string): void {
  const exists = prefs.favoriteModelIds.includes(modelId);
  prefs = {
    ...prefs,
    favoriteModelIds: exists
      ? prefs.favoriteModelIds.filter((id) => id !== modelId)
      : [...prefs.favoriteModelIds, modelId],
  };
  persistPreferences(prefs);
}

export type { AiPreferences };
