<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '@nexus-note/i18n';
  import { mapAppError } from '../../errors/mapAppError';
  import { getProvider, providerNeedsKey, type ProviderId } from '@nexus-note/ai';
  import {
    hasProviderKey,
    getProviderBaseURL,
    getProviderModelId,
    setProviderBaseURL,
    setProviderModelId,
    updateProviderKey,
    removeProviderKey,
    refreshKeyPresence,
  } from '../../stores/ai.svelte';
  import ProviderIcon from './ProviderIcon.svelte';
  import Codicon from '../../ui/Codicon.svelte';
  import IconButton from '../../ui/IconButton.svelte';

  interface Props {
    provider: ProviderId;
    onRemove?: () => void;
  }

  let { provider: providerId, onRemove }: Props = $props();

  const info = $derived(getProvider(providerId));
  const isLocal = $derived(!providerNeedsKey(providerId));
  const supportsKey = $derived(providerId === 'openai-compatible' || providerId === 'openrouter');
  const keyConnected = $derived(hasProviderKey(providerId));

  let keyDraft = $state('');
  let isEditingKey = $state(false);
  let showKey = $state(false);
  let keyError = $state<string | null>(null);
  let keySaving = $state(false);
  let baseURLDraft = $state('');
  let modelIdDraft = $state('');

  onMount(() => {
    const savedBase = getProviderBaseURL(providerId);
    const savedModel = getProviderModelId(providerId);
    if (savedBase) baseURLDraft = savedBase;
    else if (info.defaultBaseURL) baseURLDraft = info.defaultBaseURL;
    if (savedModel) modelIdDraft = savedModel;
  });

  async function openConsole() {
    try {
      const { open } = await import('@tauri-apps/plugin-shell');
      await open(info.consoleUrl);
    } catch {
      window.open(info.consoleUrl, '_blank', 'noopener,noreferrer');
    }
  }

  async function handleSaveKey() {
    const v = keyDraft.trim();
    if (!v) return;
    keyError = null;
    keySaving = true;
    try {
      await updateProviderKey(providerId, v);
      keyDraft = '';
      isEditingKey = false;
      showKey = false;
      await refreshKeyPresence();
    } catch (e) {
      keyError = mapAppError(e);
    } finally {
      keySaving = false;
    }
  }

  async function handleRemoveKey() {
    keyError = null;
    keySaving = true;
    try {
      await removeProviderKey(providerId);
      isEditingKey = false;
      await refreshKeyPresence();
    } catch (e) {
      keyError = mapAppError(e);
    } finally {
      keySaving = false;
    }
  }

  const description = $derived(t(`ai.settings.provider.${providerId}`));
</script>

<div class="provider-card">
  <div class="card-header">
    <div class="header-left">
      <span class="icon-wrap"><ProviderIcon provider={providerId} size={18} /></span>
      <div class="header-meta">
        <div class="name-row">
          <span class="provider-name">{info.label}</span>
          {#if keyConnected && !isLocal}
            <span class="badge connected">
              <Codicon name="check" size={10} />
              {t('ai.settings.connectedBadge')}
            </span>
          {:else if isLocal}
            <span class="badge local">{t('ai.settings.localBadge')}</span>
          {/if}
        </div>
        <span class="provider-desc">{description}</span>
      </div>
    </div>
    <div class="header-actions">
      <button type="button" class="link-btn" onclick={() => void openConsole()}>
        {t('ai.settings.getKey')}
        <Codicon name="link-external" size={11} />
      </button>
      {#if onRemove}
        <IconButton
          name="close"
          size={14}
          label={t('ai.settings.removeProvider')}
          onclick={onRemove}
        />
      {/if}
    </div>
  </div>

  <div class="card-body">
    {#if !isLocal || supportsKey}
      <div class="field">
        <label class="field-label" for="key-{providerId}">{t('ai.settings.apiKey')}</label>
        {#if keyConnected && !isEditingKey}
          <div class="key-saved">
            <code class="key-masked">{'••••••••••••••••••••••••'}</code>
            <div class="key-actions">
              <button type="button" class="ghost-btn" onclick={() => (isEditingKey = true)}
                >{t('ai.settings.changeKey')}</button
              >
              <button type="button" class="ghost-btn danger" onclick={() => void handleRemoveKey()}
                >{t('ai.settings.clearKey')}</button
              >
            </div>
          </div>
        {:else}
          <div class="key-input-wrap">
            <input
              id="key-{providerId}"
              type={showKey ? 'text' : 'password'}
              bind:value={keyDraft}
              placeholder={info.keyOptional
                ? t('ai.settings.keyOptionalPlaceholder')
                : t('ai.settings.pasteKeyPlaceholder')}
              class="text-input mono"
              spellcheck={false}
            />
            <button
              type="button"
              class="icon-toggle"
              onclick={() => (showKey = !showKey)}
              title={showKey ? t('ai.settings.hide') : t('ai.settings.show')}
            >
              <Codicon name={showKey ? 'eye-closed' : 'eye'} size={14} />
            </button>
          </div>
          <div class="field-actions">
            <button
              type="button"
              class="primary-btn"
              disabled={!keyDraft.trim() || keySaving}
              onclick={() => void handleSaveKey()}
            >
              {keySaving ? t('ai.settings.saving') : t('ai.settings.saveKey')}
            </button>
            {#if isEditingKey}
              <button
                type="button"
                class="ghost-btn"
                onclick={() => {
                  isEditingKey = false;
                  keyDraft = '';
                }}>{t('ai.settings.cancel')}</button
              >
            {/if}
          </div>
        {/if}
        {#if keyError}
          <p class="key-error">{keyError}</p>
        {/if}
      </div>
    {/if}

    {#if isLocal && info.defaultBaseURL}
      <div class="field">
        <label class="field-label" for="base-{providerId}">{t('ai.settings.baseUrl')}</label>
        <input
          id="base-{providerId}"
          type="text"
          bind:value={baseURLDraft}
          placeholder={info.defaultBaseURL}
          class="text-input mono"
          spellcheck={false}
          onblur={() => {
            if (baseURLDraft.trim()) setProviderBaseURL(providerId, baseURLDraft.trim());
          }}
        />
      </div>
    {/if}

    {#if isLocal || providerId === 'openrouter'}
      <div class="field">
        <label class="field-label" for="model-{providerId}">{t('ai.settings.modelId')}</label>
        <input
          id="model-{providerId}"
          type="text"
          bind:value={modelIdDraft}
          placeholder={providerId === 'ollama'
            ? 'qwen2.5:7b'
            : providerId === 'lmstudio'
              ? 'qwen2.5-coder-7b-instruct'
              : providerId === 'openrouter'
                ? 'deepseek/deepseek-chat'
                : 'gpt-4o-mini'}
          class="text-input mono"
          spellcheck={false}
          onblur={() => {
            if (modelIdDraft.trim()) setProviderModelId(providerId, modelIdDraft.trim());
          }}
        />
      </div>
    {/if}
  </div>
</div>

<style>
  .provider-card {
    border-radius: 8px;
    border: 1px solid var(--wb-border);
    background: var(--wb-editor-background);
    overflow: hidden;
  }

  .card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 14px 10px;
  }

  .header-left {
    display: flex;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .icon-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 6px;
    flex-shrink: 0;
    border: 1px solid var(--wb-border);
    background: var(--wb-editor-background);
  }

  .header-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .name-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .provider-name {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--wb-editor-foreground);
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 7px;
    border-radius: 20px;
    font-size: 10px;
    font-weight: 500;
    line-height: 1.6;
  }

  .badge.connected {
    border: 1px solid color-mix(in srgb, #10b981 35%, var(--wb-border));
    color: #059669;
  }

  .badge.local {
    border: 1px solid color-mix(in srgb, #0891b2 35%, var(--wb-border));
    color: #0891b2;
  }

  .provider-desc {
    font-size: 11.5px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.68;
    line-height: 1.35;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 11px;
    cursor: pointer;
    opacity: 0.7;
    transition:
      opacity 0.12s,
      color 0.12s,
      background 0.12s;
  }

  .link-btn:hover {
    opacity: 1;
    color: var(--wb-accent);
    background: var(--wb-list-hover-background);
  }

  .card-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0 14px 14px;
    border-top: 1px solid color-mix(in srgb, var(--wb-border) 40%, transparent);
    margin-top: 2px;
    padding-top: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field-label {
    font-size: 11px;
    font-weight: 500;
    color: var(--wb-sidebar-foreground);
    opacity: 0.72;
  }

  .key-saved {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--wb-border) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-border) 45%, transparent);
  }

  .key-masked {
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    letter-spacing: 1.5px;
    font-family: var(--font-mono, monospace);
  }

  .key-actions {
    display: flex;
    gap: 4px;
  }

  .key-input-wrap {
    display: flex;
    align-items: center;
    gap: 4px;
    border: 1px solid var(--wb-border);
    border-radius: 8px;
    background: var(--wb-sidebar-background);
    padding-right: 4px;
    transition: border-color 0.15s;
  }

  .key-input-wrap:focus-within {
    border-color: color-mix(in srgb, var(--wb-accent) 40%, var(--wb-border));
  }

  .key-input-wrap .text-input {
    border: none;
    background: transparent;
    flex: 1;
  }

  .key-input-wrap .text-input:focus {
    outline: none;
  }

  .icon-toggle {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    cursor: pointer;
    opacity: 0.55;
  }

  .icon-toggle:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--wb-border) 30%, transparent);
  }

  .text-input {
    padding: 8px 10px;
    border: 1px solid var(--wb-border);
    border-radius: 8px;
    background: var(--wb-sidebar-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    outline: none;
    width: 100%;
    box-sizing: border-box;
    transition: border-color 0.15s;
  }

  .text-input.mono {
    font-family: var(--font-mono, 'JetBrains Mono', monospace);
    font-size: 11.5px;
  }

  .text-input:focus {
    border-color: color-mix(in srgb, var(--wb-accent) 40%, var(--wb-border));
  }

  .field-actions {
    display: flex;
    gap: 6px;
    margin-top: 2px;
  }

  .primary-btn {
    padding: 6px 14px;
    border: none;
    border-radius: 7px;
    background: var(--wb-accent);
    color: white;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: opacity 0.12s;
  }

  .primary-btn:hover:not(:disabled) {
    opacity: 0.9;
  }
  .primary-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ghost-btn {
    padding: 6px 10px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 12px;
    cursor: pointer;
    opacity: 0.75;
    transition:
      opacity 0.12s,
      background 0.12s;
  }

  .ghost-btn:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--wb-border) 25%, transparent);
  }

  .ghost-btn.danger:hover {
    color: #e74c3c;
    background: color-mix(in srgb, #e74c3c 10%, transparent);
  }

  .key-error {
    margin: 0;
    font-size: 11px;
    color: #e74c3c;
    line-height: 1.4;
  }
</style>
