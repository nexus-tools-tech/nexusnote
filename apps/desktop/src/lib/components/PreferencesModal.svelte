<script lang="ts">
  import {
    getSettings,
    updateSettings,
    resetSettings,
    type EditorSettings,
  } from '../stores/settings.svelte';
  import {
    getColorScheme,
    setColorScheme,
    getDocumentAccent,
    setDocumentAccent,
  } from '../stores/theme.svelte';
  import type { ColorScheme, DocumentAccent } from '@nexus-note/theme';
  import { t, LOCALE_REGISTRY, SUPPORTED_LOCALES, isLocaleSupported } from '@nexus-note/i18n';
  import {
    getPreferencesNav,
    setPreferencesNav,
    getPreferencesSearch,
    setPreferencesSearch,
    clearPreferencesSearch,
    type PreferencesNavId,
  } from '../stores/modal-ui.svelte';
  import Codicon from '../ui/Codicon.svelte';
  import type { CodiconName } from '../ui/codicon-map';
  import SettingRow from './preferences/SettingRow.svelte';
  import SettingToggle from './preferences/SettingToggle.svelte';
  import SettingSlider from './preferences/SettingSlider.svelte';
  import SettingSelect from './preferences/SettingSelect.svelte';
  import SegmentedControl from './preferences/SegmentedControl.svelte';
  import {
    openKeyboardShortcuts,
    consumePreferencesNav,
    peekPreferencesNav,
  } from '../stores/ui.svelte';
  import AiSettingsSection from './ai/AiSettingsSection.svelte';
  import hostExtension from '@nexus-note/host-extension';
  import { invoke } from '@nexus-note/ipc';
  import {
    getJournalSessionId,
    getLogLevel,
    getLogger,
    errorFields,
    journalWarn,
  } from '@nexus-note/logger';
  import { getActiveWorkspace } from '../stores/file-system.svelte';
  import type { LogLevelValue } from '@nexus-note/logger';

  const log = getLogger('Preferences');

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  type NavId = PreferencesNavId;

  const navItems: Array<{ id: NavId; icon: CodiconName; labelKey: string }> = [
    { id: 'general', icon: 'globe', labelKey: 'preferences.nav.general' },
    { id: 'editor', icon: 'type', labelKey: 'preferences.nav.editor' },
    { id: 'appearance', icon: 'palette', labelKey: 'preferences.nav.appearance' },
    { id: 'preview', icon: 'preview', labelKey: 'preferences.nav.preview' },
    { id: 'ai', icon: 'bot', labelKey: 'preferences.nav.ai' },
    { id: 'advanced', icon: 'key', labelKey: 'preferences.nav.advanced' },
    { id: 'updates', icon: 'refresh', labelKey: 'preferences.nav.updates' },
  ];

  const sectionDescKeys: Record<NavId, string> = {
    general: 'preferences.sectionDesc.general',
    editor: 'preferences.sectionDesc.editor',
    appearance: 'preferences.sectionDesc.appearance',
    preview: 'preferences.sectionDesc.preview',
    advanced: 'preferences.sectionDesc.advanced',
    updates: 'preferences.sectionDesc.updates',
    ai: 'preferences.sectionDesc.ai',
  };

  let diagnosticsPath = $state('');
  let isStoreManaged = $state(false);
  $effect(() => {
    const adapter = hostExtension.updater;
    if (!adapter) {
      isStoreManaged = false;
      return;
    }
    void adapter.isStoreDistribution().then((store) => {
      isStoreManaged = store;
    });
  });
  // Modal-local UI state lives in modal-ui.svelte (module scope) so the
  // I18nBridge {#key} remount on language switch doesn't reset nav/search.
  const activeNav = $derived(getPreferencesNav());
  const searchQuery = $derived(getPreferencesSearch());

  const logLevelOptions = [
    { value: 'trace', labelKey: 'preferences.logLevelTrace' },
    { value: 'debug', labelKey: 'preferences.logLevelDebug' },
    { value: 'info', labelKey: 'preferences.logLevelInfo' },
    { value: 'warn', labelKey: 'preferences.logLevelWarn' },
    { value: 'error', labelKey: 'preferences.logLevelError' },
  ] as const;

  async function handleOpenLogDir(): Promise<void> {
    try {
      await invoke('open_log_dir');
    } catch (e) {
      log.warn('Failed to open log directory', { ...errorFields(e) });
    }
  }

  async function handleExportDiagnostics(): Promise<void> {
    try {
      const path = await invoke<string>('export_diagnostics', {
        sessionId: getJournalSessionId(),
        logLevel: getLogLevel(),
        locale: settings.language,
        workspaceOpen: getActiveWorkspace() != null,
        webviewUserAgent: navigator.userAgent,
        updaterMetrics: hostExtension.updater?.getMetrics() ?? null,
      });
      diagnosticsPath = path;
    } catch (e) {
      log.warn('Failed to export diagnostics', { ...errorFields(e) });
      journalWarn('diagnostics.export.failed', { ...errorFields(e) });
      diagnosticsPath = '';
    }
  }
  $effect(() => {
    const nav = peekPreferencesNav();
    if (!nav) return;
    setPreferencesNav(nav);
    consumePreferencesNav();
  });

  const settings = $derived(getSettings());
  const currentColorScheme = $derived(getColorScheme());
  const currentAccent = $derived(getDocumentAccent());
  const updater = $derived(hostExtension.updater?.getState());

  async function browseCustomCss(): Promise<void> {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const path = await open({
        title: t('preferences.customCSS'),
        filters: [{ name: t('dialog.filter.css'), extensions: ['css'] }],
        multiple: false,
      });
      if (path && typeof path === 'string') {
        updateSettings({ customCssPath: path });
      }
    } catch {
      /* web/dev fallback — manual path entry only */
    }
  }

  function openShortcutsAndClose(): void {
    openKeyboardShortcuts();
    close();
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  }

  // Fresh nav/search on every open (matches pre-store behavior); the module
  // store only exists to survive the I18nBridge remount mid-session.
  function close(): void {
    setPreferencesNav('general');
    clearPreferencesSearch();
    onClose();
  }

  function matchesSearch(label: string): boolean {
    if (!searchQuery.trim()) return true;
    return label.toLowerCase().includes(searchQuery.trim().toLowerCase());
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="overlay"
  onclick={close}
  onkeydown={handleKeydown}
  role="dialog"
  aria-modal="true"
  aria-label={t('preferences.title')}
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="prefs-shell" onclick={(e) => e.stopPropagation()}>
    <aside class="prefs-sidebar">
      <div class="sidebar-header">
        <Codicon name="settings" size={18} />
        <h2>{t('preferences.title')}</h2>
      </div>

      <div class="sidebar-search">
        <Codicon name="search" size={14} />
        <input
          type="search"
          placeholder={t('preferences.searchPlaceholder')}
          value={searchQuery}
          oninput={(e) => setPreferencesSearch((e.target as HTMLInputElement).value)}
        />
      </div>

      <nav class="sidebar-nav">
        {#each navItems as item (item.id)}
          <button
            type="button"
            class="nav-item"
            class:active={activeNav === item.id}
            onclick={() => {
              setPreferencesNav(item.id);
              clearPreferencesSearch();
            }}
          >
            <Codicon name={item.icon} size={15} />
            <span>{t(item.labelKey)}</span>
          </button>
        {/each}
      </nav>
    </aside>

    <div class="prefs-main">
      <header class="prefs-header">
        <div>
          <h3>{t(navItems.find((n) => n.id === activeNav)?.labelKey ?? 'preferences.title')}</h3>
          <p>{t(sectionDescKeys[activeNav])}</p>
        </div>
        <button type="button" class="close-btn" onclick={close} aria-label={t('modal.close')}>
          <Codicon name="close" size={16} />
        </button>
      </header>

      <div class="prefs-content">
        {#if activeNav === 'general'}
          {#if matchesSearch(t('preferences.language'))}
            <SettingRow label={t('preferences.language')} hint={t('preferences.languageHint')}>
              <SettingSelect
                value={settings.language}
                options={[
                  { value: 'auto', label: t('preferences.languageAuto') },
                  ...SUPPORTED_LOCALES.map((lc) => ({
                    value: lc,
                    label: LOCALE_REGISTRY[lc].nativeLabel,
                  })),
                ]}
                onchange={(v) => {
                  if (v === 'auto' || isLocaleSupported(v)) {
                    updateSettings({ language: v as EditorSettings['language'] });
                  }
                }}
              />
            </SettingRow>
          {/if}

          {#if matchesSearch(t('preferences.autoSave'))}
            <SettingRow label={t('preferences.autoSave')} hint={t('preferences.autoSaveHint')}>
              <SettingToggle
                checked={settings.autoSave}
                onchange={(v) => updateSettings({ autoSave: v })}
              />
            </SettingRow>
          {/if}

          {#if matchesSearch(t('preferences.externalChangeBehavior'))}
            <SettingRow
              label={t('preferences.externalChangeBehavior')}
              hint={t('preferences.externalChangeBehaviorHint')}
            >
              <SettingSelect
                value={settings.externalChangeBehavior}
                options={[
                  { value: 'ask', label: t('preferences.externalChangeBehaviorAsk') },
                  { value: 'autoReload', label: t('preferences.externalChangeBehaviorAutoReload') },
                ]}
                onchange={(v) =>
                  updateSettings({ externalChangeBehavior: v as 'ask' | 'autoReload' })}
              />
            </SettingRow>
          {/if}

          {#if matchesSearch(t('preferences.keyboardShortcuts'))}
            <SettingRow
              label={t('preferences.keyboardShortcuts')}
              hint={t('preferences.keyboardShortcutsHint')}
            >
              <button type="button" class="action-btn" onclick={openShortcutsAndClose}>
                {t('preferences.openShortcuts')}
              </button>
            </SettingRow>
          {/if}
        {:else if activeNav === 'editor'}
          {#if matchesSearch(t('preferences.typewriterMode'))}
            <SettingRow
              label={t('preferences.typewriterMode')}
              hint={t('preferences.typewriterModeHint')}
            >
              <SettingToggle
                checked={settings.typewriterMode}
                onchange={(v) => updateSettings({ typewriterMode: v })}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('preferences.focusMode'))}
            <SettingRow label={t('preferences.focusMode')} hint={t('preferences.focusModeHint')}>
              <SettingToggle
                checked={settings.focusMode}
                onchange={(v) => updateSettings({ focusMode: v })}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('preferences.showLineNumbers'))}
            <SettingRow
              label={t('preferences.showLineNumbers')}
              hint={t('preferences.showLineNumbersHint')}
            >
              <SettingToggle
                checked={settings.showLineNumbers}
                onchange={(v) => updateSettings({ showLineNumbers: v })}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('preferences.wordWrap'))}
            <SettingRow
              label={t('preferences.wordWrap')}
              hint={t('preferences.wordWrapHint')}
            >
              <SettingToggle
                checked={settings.wordWrap}
                onchange={(v) => updateSettings({ wordWrap: v })}
              />
            </SettingRow>
          {/if}

          <div class="subsection">
            <h4>{t('preferences.fontAndSizing')}</h4>
            {#if matchesSearch(t('preferences.fontSize'))}
              <SettingRow label={t('preferences.fontSize')}>
                <SettingSlider
                  value={settings.fontSize}
                  min={12}
                  max={24}
                  step={1}
                  format={(v) => `${v}px`}
                  onchange={(v) => updateSettings({ fontSize: v })}
                />
              </SettingRow>
            {/if}
            {#if matchesSearch(t('preferences.lineHeight'))}
              <SettingRow label={t('preferences.lineHeight')}>
                <SettingSlider
                  value={settings.lineHeight}
                  min={1.2}
                  max={2.0}
                  step={0.1}
                  format={(v) => v.toFixed(1)}
                  onchange={(v) => updateSettings({ lineHeight: v })}
                />
              </SettingRow>
            {/if}
            {#if matchesSearch(t('preferences.fontFamily'))}
              <SettingRow label={t('preferences.fontFamily')}>
                <SettingSelect
                  value={settings.fontFamily}
                  options={[
                    { value: 'sans', label: t('preferences.fontSans') },
                    { value: 'serif', label: t('preferences.fontSerif') },
                    { value: 'mono', label: t('preferences.fontMono') },
                  ]}
                  onchange={(v) =>
                    updateSettings({ fontFamily: v as EditorSettings['fontFamily'] })}
                />
              </SettingRow>
            {/if}
          </div>

          <div class="subsection">
            <h4>{t('preferences.workspace')}</h4>
            {#if matchesSearch(t('preferences.editorWidth'))}
              <SettingRow label={t('preferences.editorWidth')}>
                <SettingSelect
                  value={settings.editorWidth}
                  options={[
                    { value: 'compact', label: t('preferences.widthCompact') },
                    { value: 'standard', label: t('preferences.widthStandard') },
                    { value: 'spacious', label: t('preferences.widthSpacious') },
                    { value: 'expanded', label: t('preferences.widthExpanded') },
                  ]}
                  onchange={(v) =>
                    updateSettings({ editorWidth: v as EditorSettings['editorWidth'] })}
                />
              </SettingRow>
            {/if}
          </div>
        {:else if activeNav === 'appearance'}
          {#if matchesSearch(t('appearance.colorScheme'))}
            <SettingRow label={t('appearance.colorScheme')}>
              <SegmentedControl
                value={currentColorScheme}
                options={[
                  { id: 'light', label: t('appearance.light') },
                  { id: 'dark', label: t('appearance.dark') },
                  { id: 'system', label: t('appearance.system') },
                ]}
                onchange={(id) => setColorScheme(id as ColorScheme)}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('appearance.documentAccent'))}
            <SettingRow label={t('appearance.documentAccent')}>
              <SegmentedControl
                value={currentAccent}
                options={[
                  { id: 'default', label: t('appearance.accentDefault') },
                  { id: 'warm', label: t('appearance.accentWarm') },
                  { id: 'nord', label: t('appearance.accentNord') },
                  { id: 'solarized', label: t('appearance.accentSolarized') },
                ]}
                onchange={(id) => setDocumentAccent(id as DocumentAccent)}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('preferences.customCSS'))}
            <SettingRow
              label={t('preferences.customCSS')}
              hint={t('preferences.customCSSHint')}
              stacked
            >
              <div class="css-path-row">
                <input
                  type="text"
                  class="text-input"
                  value={settings.customCssPath}
                  placeholder={t('preferences.customCSSPlaceholder')}
                  oninput={(e) =>
                    updateSettings({ customCssPath: (e.target as HTMLInputElement).value })}
                />
                <button type="button" class="action-btn" onclick={browseCustomCss}
                  >{t('preferences.browseCss')}</button
                >
                {#if settings.customCssPath}
                  <button
                    type="button"
                    class="action-btn subtle"
                    onclick={() => updateSettings({ customCssPath: '' })}
                  >
                    {t('preferences.clearCss')}
                  </button>
                {/if}
              </div>
            </SettingRow>
          {/if}
        {:else if activeNav === 'preview'}
          {#if matchesSearch(t('renderer.math'))}
            <SettingRow label={t('renderer.math')}>
              <SettingToggle
                checked={settings.renderMath}
                onchange={(v) => updateSettings({ renderMath: v })}
              />
            </SettingRow>
          {/if}
          {#if matchesSearch(t('renderer.mermaid'))}
            <SettingRow label={t('renderer.mermaid')}>
              <SettingToggle
                checked={settings.renderMermaid}
                onchange={(v) => updateSettings({ renderMermaid: v })}
              />
            </SettingRow>
          {/if}
        {:else if activeNav === 'ai'}
          <AiSettingsSection />
        {:else if activeNav === 'advanced'}
          {#if matchesSearch(t('preferences.logLevel'))}
            <SettingRow label={t('preferences.logLevel')} hint={t('preferences.logLevelHint')}>
              <SettingSelect
                value={settings.logLevel}
                options={logLevelOptions.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
                onchange={(v) => updateSettings({ logLevel: v as LogLevelValue })}
              />
            </SettingRow>
          {/if}
          <SettingRow label={t('preferences.openLogDir')}>
            <button type="button" class="action-btn" onclick={() => void handleOpenLogDir()}>
              {t('preferences.openLogDir')}
            </button>
          </SettingRow>
          <SettingRow label={t('preferences.exportDiagnostics')}>
            <button type="button" class="action-btn" onclick={() => void handleExportDiagnostics()}>
              {t('preferences.exportDiagnostics')}
            </button>
          </SettingRow>
          {#if (hostExtension.hasTelemetry || settings.sentryDsn?.trim()) && matchesSearch(t('preferences.crashReporting'))}
            <SettingRow
              label={t('preferences.crashReporting')}
              hint={t('preferences.crashReportingHint')}
            >
              <SettingSelect
                value={settings.crashReporting}
                options={[
                  { value: 'ask', label: t('preferences.crashReportingAsk') },
                  { value: 'always', label: t('preferences.crashReportingAlways') },
                  { value: 'never', label: t('preferences.crashReportingNever') },
                ]}
                onchange={(v) => updateSettings({ crashReporting: v as 'ask' | 'always' | 'never' })}
              />
            </SettingRow>
          {/if}
          {#if (hostExtension.hasTelemetry || settings.sentryDsn?.trim()) && matchesSearch(t('preferences.sentryDsn'))}
            <SettingRow
              label={t('preferences.sentryDsn')}
              hint={t('preferences.sentryDsnHint')}
            >
              <div class="css-path-row">
                <input
                  type="text"
                  class="text-input"
                  value={settings.sentryDsn}
                  placeholder={t('preferences.sentryDsnPlaceholder')}
                  oninput={(e) =>
                    updateSettings({ sentryDsn: (e.target as HTMLInputElement).value })}
                />
                {#if settings.sentryDsn}
                  <button
                    type="button"
                    class="action-btn subtle"
                    onclick={() => updateSettings({ sentryDsn: '' })}
                  >
                    {t('preferences.clearCss')}
                  </button>
                {/if}
              </div>
            </SettingRow>
          {/if}
          {#if diagnosticsPath}
            <p class="footnote">
              {t('preferences.diagnosticsExported', { path: diagnosticsPath })}
            </p>
          {/if}
          {#if matchesSearch(t('preferences.mathJaxCompat'))}
            <SettingRow
              label={t('preferences.mathJaxCompat')}
              hint={t('preferences.mathJaxCompatHint')}
            >
              <SettingToggle
                checked={settings.mathJaxCompatMode}
                onchange={(v) => updateSettings({ mathJaxCompatMode: v })}
              />
            </SettingRow>
          {/if}
        {:else if activeNav === 'updates'}
          {@const updaterStatus = hostExtension.getUpdaterEndpointStatus()}
          {@const updaterAdapter = hostExtension.updater}
          {#if !updaterAdapter || !updater || updaterStatus.kind === 'external-only'}
            <SettingRow
              label={t('preferences.updatesTitle')}
              hint={updaterStatus.kind === 'external-only' ? updaterStatus.releasesUrl : 'https://github.com/nexus-tools-tech/nexusnote/releases'}
            >
              {@const releasesHref = updaterStatus.kind === 'external-only' ? updaterStatus.releasesUrl : 'https://github.com/nexus-tools-tech/nexusnote/releases'}
              <div class="update-actions">
                <button
                  type="button"
                  class="action-btn"
                  onclick={async () => {
                    try {
                      const { open } = await import('@tauri-apps/plugin-shell');
                      await open(releasesHref);
                    } catch {
                      window.open(releasesHref, '_blank', 'noopener,noreferrer');
                    }
                  }}
                >
                  {t('preferences.openGitHubReleases')}
                </button>
              </div>
            </SettingRow>
          {:else if isStoreManaged}
            <SettingRow
              label={t('preferences.updatesStoreManaged')}
              hint={t('preferences.updatesStoreManagedHint')}
            >
              <div class="update-actions">
                <button
                  type="button"
                  class="action-btn"
                  onclick={async () => {
                    try {
                      const { open } = await import('@tauri-apps/plugin-shell');
                      await open('ms-windows-store://downloadsandupdates');
                    } catch {
                      /* fallback */
                    }
                  }}
                >
                  {t('preferences.openStoreUpdates')}
                </button>
              </div>
            </SettingRow>
          {:else}
            <SettingRow
              label={t('preferences.autoCheckUpdates')}
              hint={t('preferences.autoCheckUpdatesHint')}
            >
              <SettingToggle
                checked={settings.autoCheckUpdates}
                onchange={(v) => updateSettings({ autoCheckUpdates: v })}
              />
            </SettingRow>
            <SettingRow
              label={t('preferences.autoDownloadUpdates')}
              hint={t('preferences.autoDownloadUpdatesHint')}
            >
              <SettingToggle
                checked={settings.autoDownloadUpdates}
                onchange={(v) => {
                  updateSettings({ autoDownloadUpdates: v });
                  if (v && updater.updateAvailable && !updater.readyToRestart && !updater.downloading) {
                    void updaterAdapter.downloadAvailableUpdate();
                  }
                }}
              />
            </SettingRow>
            <SettingRow
              label={t('preferences.updatesTitle')}
              hint={updater.readyToRestart
                ? t('preferences.updatesReady', { version: updater.remoteVersion ?? '' })
                : updater.installing
                  ? t('titleBar.installingUpdate')
                  : updater.downloading
                    ? t('preferences.downloadingProgress', {
                        progress:
                          updater.downloadProgress?.progress != null
                            ? String(updater.downloadProgress.progress)
                            : '…',
                      })
                    : updater.updateAvailable
                      ? t('preferences.updatesAvailable', { version: updater.remoteVersion ?? '' })
                      : updater.checking
                        ? t('preferences.updatesChecking')
                        : updater.failureKind
                          ? t(`error.updater.${updater.failureKind}`)
                          : t('preferences.updatesIdle')}
            >
              <div class="update-actions">
                {#if updater.readyToRestart}
                  <button type="button" class="action-btn primary" onclick={() => updaterAdapter.restartApp()}
                    >{t('preferences.restartNow')}</button
                  >
                {:else if updater.updateAvailable}
                  {#if updater.downloading}
                    <button type="button" class="action-btn" onclick={() => updaterAdapter.cancelDownload()}
                      >{t('preferences.cancelDownload')}</button
                    >
                  {:else}
                    <button
                      type="button"
                      class="action-btn primary"
                      onclick={() => updaterAdapter.downloadAvailableUpdate()}
                    >
                      {t('preferences.downloadUpdate')}
                    </button>
                    <button type="button" class="action-btn" onclick={() => updaterAdapter.skipAvailableVersion()}>
                      {t('preferences.skipVersion')}
                    </button>
                  {/if}
                {:else}
                  <button
                    type="button"
                    class="action-btn"
                    disabled={updater.checking}
                    onclick={() => updaterAdapter.checkForUpdates()}
                  >
                    {t('preferences.checkUpdates')}
                  </button>
                {/if}
              </div>
            </SettingRow>
            {#if updater.downloading && updater.downloadProgress}
              <div
                class="update-progress"
                role="progressbar"
                aria-label={t('preferences.downloading')}
              >
                <div
                  class="update-progress-bar"
                  style={updater.downloadProgress.progress != null
                    ? `width: ${updater.downloadProgress.progress}%`
                    : 'width: 12%'}
                ></div>
              </div>
            {/if}
            {#if updater.updateNotes && (updater.updateAvailable || updater.readyToRestart)}
              <p class="footnote update-notes">{updater.updateNotes}</p>
            {/if}
            {#if updater.lastCheckAt}
              <p class="footnote">
                {t('preferences.lastCheckAt', { time: updater.lastCheckAt })}
              </p>
            {/if}
            {#if updater.skippedVersion}
              <SettingRow
                label={t('preferences.skippedVersion', { version: updater.skippedVersion })}
              >
                <button type="button" class="action-btn" onclick={() => updaterAdapter.clearSkippedVersion()}>
                  {t('preferences.clearSkippedVersion')}
                </button>
              </SettingRow>
            {/if}
            {#if updater.error}
              <p class="error-text">
                {updater.failureKind
                  ? t(`error.updater.${updater.failureKind}`)
                  : t('error.updater.failed')}
              </p>
            {/if}
          {/if}
        {/if}
      </div>

      <footer class="prefs-footer">
        <button type="button" class="btn-secondary" onclick={resetSettings}
          >{t('preferences.resetDefaults')}</button
        >
        <button type="button" class="btn-primary" onclick={close}>{t('preferences.done')}</button>
      </footer>
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(15, 23, 42, 0.42);
    backdrop-filter: blur(4px);
    padding: 24px;
  }

  .prefs-shell {
    width: min(920px, 100%);
    height: min(680px, calc(100vh - 48px));
    display: grid;
    grid-template-columns: 220px 1fr;
    border-radius: 14px;
    overflow: hidden;
    background: var(--wb-editor-background);
    border: 1px solid var(--wb-border);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.22);
    animation: slide-up-subtle 0.2s ease-out;
  }

  .prefs-sidebar {
    display: flex;
    flex-direction: column;
    background: color-mix(
      in srgb,
      var(--wb-sidebar-background, var(--wb-editor-background)) 92%,
      var(--wb-border)
    );
    border-right: 1px solid var(--wb-border);
    padding: 16px 12px;
    gap: 12px;
  }

  .sidebar-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px 8px;
    color: var(--wb-editor-foreground);
  }

  .sidebar-header h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .sidebar-search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px solid var(--wb-border);
    background: var(--wb-editor-background);
    color: var(--wb-sidebar-foreground);
  }

  .sidebar-search input {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 12px;
    outline: none;
    min-width: 0;
  }

  .sidebar-search input::placeholder {
    color: var(--wb-sidebar-foreground);
    opacity: 0.55;
  }

  .sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    overflow-y: auto;
  }

  .nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition:
      background 0.12s,
      color 0.12s;
  }

  .nav-item:hover {
    background: var(--wb-list-hover-background);
    color: var(--wb-editor-foreground);
  }

  .nav-item.active {
    background: color-mix(in srgb, var(--wb-accent) 14%, var(--wb-editor-background));
    color: var(--wb-accent);
    font-weight: 600;
  }

  .prefs-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .prefs-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 20px 24px 12px;
    border-bottom: 1px solid color-mix(in srgb, var(--wb-border) 60%, transparent);
    flex-shrink: 0;
  }

  .prefs-header h3 {
    margin: 0 0 4px;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--wb-editor-foreground);
  }

  .prefs-header p {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--wb-sidebar-foreground);
    opacity: 0.78;
    max-width: 480px;
  }

  .close-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    cursor: pointer;
    opacity: 0.7;
    transition:
      opacity 0.12s,
      background 0.12s;
    flex-shrink: 0;
  }

  .close-btn:hover {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }

  .prefs-content {
    flex: 1;
    overflow-y: auto;
    padding: 8px 24px 16px;
  }

  .subsection {
    margin-top: 8px;
    padding-top: 4px;
  }

  .subsection h4 {
    margin: 12px 0 4px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--wb-sidebar-foreground);
    opacity: 0.65;
  }

  .css-path-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    width: 100%;
  }

  .css-path-row .text-input {
    flex: 1 1 200px;
    min-width: 0;
  }
  .text-input {
    padding: 6px 10px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    font-family: var(--font-mono);
  }

  .text-input:focus {
    outline: 2px solid color-mix(in srgb, var(--wb-accent) 35%, transparent);
    outline-offset: 1px;
  }

  .action-btn {
    padding: 6px 12px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background 0.12s,
      border-color 0.12s;
  }

  .action-btn:hover:not(:disabled) {
    background: var(--wb-list-hover-background);
  }

  .action-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .action-btn.primary {
    background: var(--wb-accent);
    border-color: var(--wb-accent);
    color: white;
  }

  .action-btn.primary:hover:not(:disabled) {
    filter: brightness(1.05);
  }

  .action-btn.subtle {
    border-color: transparent;
    background: transparent;
    color: var(--wb-sidebar-foreground);
  }

  .update-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .update-progress {
    margin: 0 0 12px;
    height: 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--wb-accent) 18%, transparent);
    overflow: hidden;
  }

  .update-progress-bar {
    height: 100%;
    border-radius: 999px;
    background: var(--wb-accent);
    transition: width 0.2s;
  }

  .update-notes {
    white-space: pre-wrap;
    word-break: break-word;
  }

  .error-text {
    margin: 0 0 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: color-mix(in srgb, #e11d48 10%, transparent);
    color: #e11d48;
    font-size: 12px;
    line-height: 1.45;
  }

  .prefs-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 14px 24px;
    border-top: 1px solid var(--wb-border);
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-editor-background) 96%, var(--wb-border));
  }

  .btn-primary,
  .btn-secondary {
    padding: 8px 18px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      filter 0.12s,
      background 0.12s;
  }

  .btn-primary {
    border: none;
    background: var(--wb-accent);
    color: white;
  }

  .btn-primary:hover {
    filter: brightness(1.05);
  }

  .btn-secondary {
    background: transparent;
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
  }

  .btn-secondary:hover {
    background: var(--wb-list-hover-background);
  }
</style>
