/**
 * API key storage — keys never leave the Rust/OS keychain layer.
 *
 * The frontend only tracks **presence** (configured or not). Actual key material
 * is read exclusively by the Rust `ai_stream_chat` proxy at request time.
 */

import { getLogger, errorFields } from '@nexus-note/logger';
import { PROVIDERS, providerNeedsKey, type ProviderId } from './config';

const log = getLogger('AI:Keyring');

/** @deprecated Keys are not exposed to the frontend — use ProviderKeyPresence. */
export type ProviderKeys = Record<ProviderId, string | null>;

export type ProviderKeyPresence = Record<ProviderId, boolean>;

export const EMPTY_KEY_PRESENCE: ProviderKeyPresence = {
  openai: false,
  anthropic: false,
  google: false,
  xai: false,
  cerebras: false,
  groq: false,
  deepseek: false,
  mistral: false,
  openrouter: false,
  'openai-compatible': false,
  lmstudio: true,
  ollama: true,
};

/** @deprecated Use EMPTY_KEY_PRESENCE */
export const EMPTY_PROVIDER_KEYS: ProviderKeys = {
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

const KEYRING_SERVICE = 'com.nexusnote.app';

const OPTIONAL_KEY_PROVIDERS: ProviderId[] = ['openrouter', 'openai-compatible'];

function providerStoresKey(id: ProviderId): boolean {
  return providerNeedsKey(id) || OPTIONAL_KEY_PROVIDERS.includes(id);
}

let cachedPresence: ProviderKeyPresence | null = null;

const memoryFallback: ProviderKeyPresence = { ...EMPTY_KEY_PRESENCE };

async function getInvoke() {
  try {
    const { invoke } = await import('@nexus-note/ipc');
    return invoke;
  } catch {
    log.warn('IPC not available — using in-memory fallback');
    return null;
  }
}

/** Load key presence flags (never returns key material). */
export async function getAllKeyPresence(force = false): Promise<ProviderKeyPresence> {
  if (!force && cachedPresence) return { ...cachedPresence };

  const invoke = await getInvoke();
  if (!invoke) return { ...memoryFallback };

  try {
    const need = PROVIDERS.filter((p) => providerStoresKey(p.id) && p.keyringAccount);
    const accounts = need.map((p) => p.keyringAccount);
    const results = await invoke<boolean[]>('secrets_has_all', {
      service: KEYRING_SERVICE,
      accounts,
    });

    const presence = { ...EMPTY_KEY_PRESENCE };
    need.forEach((p, i) => {
      presence[p.id] = !!results[i];
    });
    cachedPresence = presence;
    return { ...presence };
  } catch (e) {
    log.warn('Failed to load key presence from Rust backend', {
      ...errorFields(e),
    });
    return { ...memoryFallback };
  }
}

/** @deprecated Use getAllKeyPresence — keys are not exposed to the frontend. */
export async function getAllKeys(): Promise<ProviderKeys> {
  const presence = await getAllKeyPresence();
  const keys = { ...EMPTY_PROVIDER_KEYS };
  for (const p of PROVIDERS) {
    keys[p.id] = presence[p.id] ? '***' : null;
  }
  return keys;
}

async function persistKey(provider: ProviderId, value: string | null): Promise<void> {
  const invoke = await getInvoke();
  const account = getKeyringAccount(provider);

  if (!invoke) {
    memoryFallback[provider] = value !== null;
    cachedPresence = { ...memoryFallback };
    return;
  }

  try {
    if (value === null) {
      await invoke('secrets_delete', { service: KEYRING_SERVICE, account });
    } else {
      await invoke('secrets_set', { service: KEYRING_SERVICE, account, password: value });
    }
    cachedPresence = null;
  } catch (e) {
    log.warn('Failed to persist key', {
      provider,
      ...errorFields(e),
    });
    throw e;
  }
}

/** @deprecated Keys are not readable from the frontend. */
export async function getKey(_provider: ProviderId): Promise<string | null> {
  return null;
}

export async function setKey(provider: ProviderId, key: string): Promise<void> {
  if (!providerStoresKey(provider)) {
    throw new Error(`${provider} does not use an API key`);
  }
  const trimmed = key.trim();
  if (!trimmed) throw new Error('API key is empty');
  await persistKey(provider, trimmed);
}

export async function clearKey(provider: ProviderId): Promise<void> {
  if (cachedPresence && !cachedPresence[provider]) return;
  await persistKey(provider, null);
}

export function hasAnyKey(presence: ProviderKeyPresence): boolean {
  return PROVIDERS.some((p) => providerNeedsKey(p.id) && presence[p.id]);
}

export function hasProviderKey(presence: ProviderKeyPresence, provider: ProviderId): boolean {
  if (!providerStoresKey(provider)) return true;
  return !!presence[provider];
}

function getKeyringAccount(provider: ProviderId): string {
  const p = PROVIDERS.find((x) => x.id === provider);
  return p?.keyringAccount ?? `${provider}-api-key`;
}

export { PROVIDERS };
