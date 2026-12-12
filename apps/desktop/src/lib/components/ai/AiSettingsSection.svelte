<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '@nexus-note/i18n';
  import {
    PROVIDERS,
    isLocalOnlyModelId,
    type ProviderId,
    MODELS,
    DEFAULT_MODEL_ID,
    getModel,
    providerNeedsKey,
    hasProviderKey,
    type ModelId,
  } from '@nexus-note/ai';
  import {
    initAiStore,
    getAiPreferences,
    getKeyPresence,
    enableProvider,
    disableProvider,
    setSelectedModelId,
    updateAiPreferences,
    isPlatformLlmActive,
  } from '../../stores/ai.svelte';
  import hostExtension from '@nexus-note/host-extension';
  import SettingRow from '../preferences/SettingRow.svelte';
  import ProviderIcon from './ProviderIcon.svelte';
  import ProviderCard from './ProviderCard.svelte';

  let hydrated = $state(false);

  onMount(async () => {
    await initAiStore();
    hydrated = true;
  });

  const platformActive = $derived(isPlatformLlmActive());
  const prefs = $derived(getAiPreferences());
  const defaultModel = $derived(prefs.selectedModelId);
  const defaultModelInfo = $derived(
    (() => {
      try {
        return getModel(defaultModel as ModelId);
      } catch {
        return getModel(DEFAULT_MODEL_ID);
      }
    })(),
  );

  const addableProviders = $derived(
    PROVIDERS.filter((p) => !prefs.enabledProviders.includes(p.id)),
  );

  const enabledProviderList = $derived(
    PROVIDERS.filter((p) => prefs.enabledProviders.includes(p.id)),
  );

  const PLACEHOLDER_MODEL_IDS = new Set([
    'openrouter-custom',
    'openai-compatible-custom',
    'lmstudio-local',
    'ollama-local',
  ]);

  function isSelectableModel(modelId: string): boolean {
    if (PLACEHOLDER_MODEL_IDS.has(modelId)) return true;
    if (modelId.endsWith('-custom') || modelId.endsWith('-local')) return false;
    return true;
  }

  const presence = $derived(getKeyPresence());

  function isProviderConfigured(provider: ProviderId): boolean {
    if (!prefs.enabledProviders.includes(provider)) return false;
    if (providerNeedsKey(provider)) {
      return !!presence && hasProviderKey(presence, provider);
    }
    if (provider === 'lmstudio') {
      return !!prefs.providerModelIds.lmstudio?.trim();
    }
    if (provider === 'ollama') {
      return !!prefs.providerModelIds.ollama?.trim();
    }
    if (provider === 'openai-compatible') {
      return (
        !!prefs.providerBaseURLs['openai-compatible']?.trim() &&
        !!prefs.providerModelIds['openai-compatible']?.trim()
      );
    }
    if (provider === 'openrouter') {
      return (
        !!prefs.providerModelIds.openrouter?.trim() ||
        (!!presence && hasProviderKey(presence, provider))
      );
    }
    return true;
  }

  const modelsByProvider = $derived(
    PROVIDERS.map((p) => ({
      provider: p,
      models: MODELS.filter((m) => m.provider === p.id && isSelectableModel(m.id)),
    })).filter((g) => {
      if (g.models.length === 0) return false;
      if (isProviderConfigured(g.provider.id)) return true;
      if (platformActive && g.provider.id === 'deepseek') return true;
      return false;
    }),
  );

  function handleDefaultModelChange(value: string) {
    setSelectedModelId(value);
  }

  import { invoke } from '@nexus-note/ipc';
  import { getCurrentWorkspace, workspaceKeyFor } from '../../stores/file-system.svelte';

  let historySizeText = $state('—');

  $effect(() => {
    if (!hydrated) return;
    void (async () => {
      try {
        const bytes = await invoke<number>('chat_estimate_size');
        historySizeText =
          bytes > 1048576
            ? `${(bytes / 1048576).toFixed(1)} MB`
            : `${Math.max(1, Math.round(bytes / 1024))} KB`;
      } catch {
        historySizeText = '—';
      }
    })();
  });

  async function handleClearHistory() {
    const ws = getCurrentWorkspace();
    if (!ws) return;
    if (!window.confirm(t('ai.history.clearWorkspaceConfirm'))) return;
    try {
      await invoke('chat_clear_workspace', {
        workspaceKey: workspaceKeyFor(ws.kind, ws.path),
      });
      const { refreshHistorySummaries } = await import('../../stores/ai-chat.svelte');
      await refreshHistorySummaries();
      historySizeText = '1 KB';
    } catch {
      /* ignore */
    }
  }

  function handleAddProvider(providerId: ProviderId) {
    enableProvider(providerId);
  }

  function handleRemoveProvider(providerId: ProviderId) {
    disableProvider(providerId);
  }
</script>

<div class="ai-section">
  {#if !hydrated}
    <p class="loading-text">{t('ai.settings.loading')}</p>
  {:else}
    {#if platformActive}
      <div class="platform-banner">
        <span class="platform-badge">{hostExtension.getPlatformPlanBadge()}</span>
        <div class="platform-banner-text">
          <strong>{t('ai.settings.platformConnected')}</strong>
          <span>{t('ai.settings.platformConnectedDesc')}</span>
        </div>
      </div>
    {/if}

    <SettingRow
      label={t('ai.settings.defaultModel')}
      hint={modelsByProvider.length > 0
        ? (platformActive && enabledProviderList.length === 0
            ? (hostExtension.isLoggedIn() ? t('ai.settings.platformProActive') : t('ai.settings.platformFreeActive'))
            : t('ai.settings.providersConnected', { count: enabledProviderList.length }))
        : t('ai.settings.addProviderFirst')}
    >
      {#if modelsByProvider.length === 0}
        <span class="muted">{t('ai.settings.addProviderFirstShort')}</span>
      {:else}
        <select
          class="select"
          value={defaultModel}
          onchange={(e) => handleDefaultModelChange((e.target as HTMLSelectElement).value)}
        >
          {#each modelsByProvider as group (group.provider.id)}
            <optgroup label={group.provider.label + (platformActive && !prefs.enabledProviders.includes(group.provider.id) ? t('ai.settings.proRemoteSuffix') : '')}>
              {#each group.models as model (model.id)}
                <option value={model.id}>{model.label}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
      {/if}
    </SettingRow>

    {#if (enabledProviderList.length > 0 || platformActive) && defaultModelInfo}
      <SettingRow
        label={t('ai.settings.currentDefault')}
        hint={t('ai.settings.currentDefaultHint')}
      >
        <span class="model-name">{defaultModelInfo.label}</span>
      </SettingRow>
    {/if}

    {#if addableProviders.length > 0}
      <section class="subsection">
        <h4 class="subsection-title">{t('ai.settings.addProvider')}</h4>
        <div class="provider-grid">
          {#each addableProviders as p (p.id)}
            <button type="button" class="provider-tile" onclick={() => handleAddProvider(p.id)}>
              <ProviderIcon provider={p.id} size={16} />
              <span class="tile-label">{p.label}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}

    <section class="subsection">
      <h4 class="subsection-title">
        {t('ai.settings.connected')}
        {#if enabledProviderList.length > 0}
          <span class="count">{enabledProviderList.length}</span>
        {/if}
      </h4>

      {#if enabledProviderList.length === 0}
        <p class="empty-hint">{t('ai.settings.emptyHint')}</p>
        {#if !platformActive && hostExtension.AiEmptyKeyHintComponent}
          {@const AiEmptyKeyHint = hostExtension.AiEmptyKeyHintComponent}
          <AiEmptyKeyHint />
        {/if}
      {:else}
        <div class="connected-list">
          {#each enabledProviderList as p (p.id)}
            <ProviderCard provider={p.id} onRemove={() => handleRemoveProvider(p.id)} />
          {/each}
        </div>
      {/if}
    </section>

    <section class="subsection">
      <h4 class="subsection-title">{t('ai.settings.inline')}</h4>
      <SettingRow
        label={t('ai.settings.ghostCompletion')}
        hint={t('ai.settings.ghostCompletionHint')}
      >
        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={prefs.ghostCompletion !== false}
            onchange={(e) =>
              updateAiPreferences({
                ghostCompletion: (e.target as HTMLInputElement).checked,
              })}
          />
          {t('ai.settings.ghostCompletionEnable')}
        </label>
      </SettingRow>
      <SettingRow
        label={t('ai.settings.completionLength')}
        hint={t('ai.settings.completionLengthHint')}
      >
        <select
          class="select"
          value={prefs.completionLength ?? 'medium'}
          onchange={(e) =>
            updateAiPreferences({
              completionLength: (e.target as HTMLSelectElement).value as
                | 'short'
                | 'medium'
                | 'long',
            })}
        >
          <option value="short">{t('ai.settings.completionLength.short')}</option>
          <option value="medium">{t('ai.settings.completionLength.medium')}</option>
          <option value="long">{t('ai.settings.completionLength.long')}</option>
        </select>
      </SettingRow>
      <SettingRow
        label={t('ai.settings.languagePreference')}
        hint={t('ai.settings.languagePreferenceHint')}
      >
        <select
          class="select"
          value={prefs.languagePreference ?? 'auto'}
          onchange={(e) =>
            updateAiPreferences({
              languagePreference: (e.target as HTMLSelectElement).value,
            })}
        >
          <option value="auto">{t('ai.settings.langPref.auto')}</option>
          <option value="app">{t('ai.settings.langPref.app')}</option>
          <option value="zh-CN">{t('ai.settings.langPref.zhCN')}</option>
          <option value="zh-TW">{t('ai.settings.langPref.zhTW')}</option>
          <option value="en">{t('ai.settings.langPref.en')}</option>
          <option value="ja">{t('ai.settings.langPref.ja')}</option>
          <option value="ko">{t('ai.settings.langPref.ko')}</option>
          <option value="de">{t('ai.settings.langPref.de')}</option>
          <option value="fr">{t('ai.settings.langPref.fr')}</option>
          <option value="es">{t('ai.settings.langPref.es')}</option>
          <option value="pt-BR">{t('ai.settings.langPref.ptBR')}</option>
          <option value="ru">{t('ai.settings.langPref.ru')}</option>
        </select>
      </SettingRow>
      <SettingRow
        label={t('ai.settings.completionTone')}
        hint={t('ai.settings.completionToneHint')}
      >
        <input
          class="select"
          type="text"
          value={prefs.completionTone ?? ''}
          placeholder={t('ai.settings.completionTonePlaceholder')}
          onchange={(e) =>
            updateAiPreferences({
              completionTone: (e.target as HTMLInputElement).value,
            })}
        />
      </SettingRow>
      <SettingRow label={t('ai.settings.bannedWords')} hint={t('ai.settings.bannedWordsHint')}>
        <input
          class="select"
          type="text"
          value={prefs.bannedWords ?? ''}
          placeholder={t('ai.settings.bannedWordsPlaceholder')}
          onchange={(e) =>
            updateAiPreferences({
              bannedWords: (e.target as HTMLInputElement).value,
            })}
        />
      </SettingRow>
    </section>

    <section class="subsection">
      <h4 class="subsection-title">{t('ai.agent.settings')}</h4>
      <SettingRow label={t('ai.agent.defaultRole')} hint={t('ai.agent.defaultRoleHint')}>
        <select
          class="select"
          value={prefs.agentDefaultRole ?? 'editor'}
          onchange={(e) =>
            updateAiPreferences({
              agentDefaultRole: (e.target as HTMLSelectElement).value as
                | 'analyst'
                | 'editor'
                | 'planner',
            })}
        >
          <option value="analyst">{t('ai.agent.roleAnalyst')}</option>
          <option value="editor">{t('ai.agent.roleEditor')}</option>
          <option value="planner">{t('ai.agent.rolePlanner')}</option>
        </select>
      </SettingRow>
      <SettingRow label={t('ai.agent.maxSteps')} hint={t('ai.agent.maxStepsHint')}>
        <input
          type="number"
          class="select"
          min="5"
          max="100"
          value={prefs.agentMaxSteps ?? 50}
          onchange={(e) =>
            updateAiPreferences({
              agentMaxSteps: Number((e.target as HTMLInputElement).value) || 50,
            })}
        />
      </SettingRow>
      <SettingRow label={t('ai.agent.shellTool')} hint={t('ai.agent.shellToolHint')}>
        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={prefs.agentShellEnabled ?? false}
            onchange={(e) =>
              updateAiPreferences({
                agentShellEnabled: (e.target as HTMLInputElement).checked,
              })}
          />
          {t('ai.agent.shellAllow')}
        </label>
      </SettingRow>
      <SettingRow label={t('ai.agent.permissionRules')} hint={t('ai.agent.permissionRulesHint')}>
        <textarea
          class="rules-input"
          rows="5"
          value={(prefs.agentPermissionRules ?? [])
            .map((r) => `${r.permission} ${r.pattern} ${r.action}`)
            .join('\n')}
          onchange={(e) => {
            const lines = (e.target as HTMLTextAreaElement).value.split('\n');
            const rules = lines
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => {
                const [permission, pattern, action] = line.split(/\s+/);
                if (!permission || !pattern || !action) return null;
                if (action !== 'allow' && action !== 'ask' && action !== 'deny') return null;
                return { permission, pattern, action: action as 'allow' | 'ask' | 'deny' };
              })
              .filter((r): r is NonNullable<typeof r> => r !== null);
            updateAiPreferences({ agentPermissionRules: rules });
          }}
          placeholder="write *.env deny&#10;shell * deny"
        ></textarea>
      </SettingRow>
    </section>

    <section class="subsection">
      <h4 class="subsection-title">{t('ai.history.title')}</h4>
      <SettingRow label={t('ai.settings.chatHistory')} hint={t('ai.settings.chatHistoryHint')}>
        <label class="checkbox-row">
          <input
            type="checkbox"
            checked={prefs.chatHistoryEnabled !== false}
            onchange={(e) =>
              updateAiPreferences({
                chatHistoryEnabled: (e.target as HTMLInputElement).checked,
              })}
          />
          {t('ai.settings.chatHistory')}
        </label>
      </SettingRow>
      <SettingRow label={t('ai.settings.historySize')} hint={t('ai.settings.chatHistoryHint')}>
        <span class="muted">{historySizeText}</span>
      </SettingRow>
      <SettingRow
        label={t('ai.settings.clearHistory')}
        hint={t('ai.history.clearWorkspaceConfirm')}
      >
        <button type="button" class="select" onclick={() => void handleClearHistory()}>
          {t('ai.history.clearWorkspace')}
        </button>
      </SettingRow>
    </section>

    <p class="footnote">{t('ai.settings.footnote')}</p>
  {/if}
</div>

<style>
  .ai-section {
    display: flex;
    flex-direction: column;
  }

  .loading-text {
    margin: 16px 0;
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.6;
  }

  .select {
    min-width: 220px;
    padding: 6px 28px 6px 10px;
    border: 1px solid var(--wb-border);
    border-radius: var(--radius-md, 6px);
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 13px;
    cursor: pointer;
    appearance: none;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 8px center;
  }

  .select:focus {
    outline: 2px solid color-mix(in srgb, var(--wb-accent) 35%, transparent);
    outline-offset: 1px;
  }

  .muted {
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.55;
  }

  .model-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--wb-editor-foreground);
  }

  .subsection {
    margin-top: 4px;
    padding-top: 8px;
  }

  .subsection-title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 8px 0 10px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--wb-sidebar-foreground);
    opacity: 0.65;
  }

  .count {
    font-size: 10px;
    font-weight: 600;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--wb-list-hover-background);
    color: var(--wb-editor-foreground);
    text-transform: none;
    letter-spacing: 0;
    opacity: 1;
  }

  .provider-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: var(--space-sm, 8px);
  }

  .provider-tile {
    display: flex;
    align-items: center;
    gap: var(--space-sm, 8px);
    padding: 10px 12px;
    border: 1px solid var(--wb-border);
    border-radius: var(--radius-lg, 8px);
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition:
      background 0.1s,
      border-color 0.1s;
  }

  .provider-tile:hover {
    background: var(--wb-list-hover-background);
    border-color: color-mix(in srgb, var(--wb-border) 100%, var(--wb-accent) 15%);
  }

  .tile-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty-hint {
    margin: 0 0 8px;
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.55;
    line-height: 1.5;
  }

  .connected-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm, 10px);
  }

  .footnote {
    margin: 16px 0 4px;
    padding-top: 12px;
    border-top: 1px solid color-mix(in srgb, var(--wb-border) 50%, transparent);
    font-size: 11px;
    line-height: 1.45;
    color: var(--wb-sidebar-foreground);
    opacity: 0.55;
  }

  .checkbox-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }

  .rules-input {
    width: 100%;
    min-height: 90px;
    padding: 8px 10px;
    border: 1px solid var(--wb-border);
    border-radius: var(--radius-md, 6px);
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-family: var(--font-mono);
    font-size: 12px;
    resize: vertical;
  }

  .platform-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
    padding: 10px 14px;
    border: 1px solid color-mix(in srgb, var(--wb-accent, #3b82f6) 30%, transparent);
    border-radius: var(--radius-md, 6px);
    background: color-mix(in srgb, var(--wb-accent, #3b82f6) 8%, var(--wb-editor-background));
  }

  .platform-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--wb-accent, #3b82f6);
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.5px;
  }

  .platform-banner-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    line-height: 1.4;
  }

  .platform-banner-text strong {
    color: var(--wb-editor-foreground);
    font-size: 13px;
    font-weight: 600;
  }

  .platform-banner-text span {
    color: var(--wb-sidebar-foreground);
    opacity: 0.8;
  }
</style>
