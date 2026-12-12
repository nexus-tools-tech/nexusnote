<script lang="ts">
  /**
   * StatusBar — VS Code-style bottom status bar.
   *
   * Replaces the old Toolbar.svelte. Shows document stats on the left,
   * editor mode and settings on the right.
   */

  import { getWordMetrics, getActiveTab, getCachedDocumentEncoding } from '../stores/doc-model.svelte';
  import { resolveHandler, handlerIdForKind } from '@nexus-note/document-core';
  import { getSettings, updateSettings } from '../stores/settings.svelte';
  import { getUserError, clearUserError } from '../stores/ui.svelte';
  import { t } from '@nexus-note/i18n';
  import {
    getColorScheme,
    setColorScheme,
    getDocumentAccent,
    setDocumentAccent,
  } from '../stores/theme.svelte';
  import type { ColorScheme, DocumentAccent } from '@nexus-note/theme';
  import Codicon from '../ui/Codicon.svelte';
  import hostExtension from '@nexus-note/host-extension';
  import { handleInlinePrompt } from '../commands/handlers';

  interface Props {
    onOpenCommandPalette: () => void;
    onOpenPreferences: () => void;
    onOpenExport: () => void;
  }

  let { onOpenCommandPalette, onOpenPreferences, onOpenExport }: Props = $props();

  const metrics = $derived(getWordMetrics());
  const settings = $derived(getSettings());
  const activeTab = $derived(getActiveTab());
  const handlerStatus = $derived(
    activeTab ? resolveHandler(activeTab.kind)?.getStatusBar?.(activeTab) : null,
  );
  const encodingLabel = $derived(
    activeTab?.path
      ? (getCachedDocumentEncoding(activeTab.path) ??
        activeTab.meta?.encoding ??
        'UTF-8')
      : 'UTF-8',
  );
  const fileTypeLabel = $derived(
    activeTab ? handlerIdForKind(activeTab.kind).toUpperCase() : '',
  );
  const isTextDocument = $derived(activeTab?.editable ?? false);
  const isMarkdown = $derived(
    activeTab?.kind.family === 'text' && activeTab?.kind.subtype === 'markdown',
  );
  const showLineNumbersIndicator = $derived(
    settings.showLineNumbers &&
      !!activeTab &&
      activeTab.kind.family === 'text' &&
      activeTab.kind.subtype !== 'markdown',
  );
  const scheme = $derived(getColorScheme());
  const accent = $derived(getDocumentAccent());
  const userError = $derived(getUserError());

  function handleToggleAutoSave() {
    updateSettings({ autoSave: !settings.autoSave });
  }

  function handleToggleColorScheme() {
    const next: ColorScheme = scheme === 'dark' ? 'light' : 'dark';
    setColorScheme(next);
  }

  // ── Document accent cycle ──────────────────────────────────────────
  const accentList: DocumentAccent[] = ['default', 'warm', 'nord', 'solarized'];

  const accentLabelKey: Record<DocumentAccent, string> = {
    default: 'appearance.accentDefault',
    warm: 'appearance.accentWarm',
    nord: 'appearance.accentNord',
    solarized: 'appearance.accentSolarized',
  };

  function dotStyle(a: DocumentAccent): string {
    return a === accent ? 'background: var(--wb-doc-accent)' : 'background: var(--wb-border)';
  }
</script>

<footer
  class="statusbar"
  style="background: var(--wb-statusbar-background); color: var(--wb-statusbar-foreground);"
>
  {#if userError}
    <div class="statusbar-error" role="alert">
      <span>{userError}</span>
      <button
        type="button"
        class="statusbar-error-dismiss"
        onclick={() => clearUserError()}
        aria-label={t('common.close')}>×</button
      >
    </div>
  {/if}
  <div class="statusbar-left">
    {#if activeTab}
      <span class="statusbar-item statusbar-path" title={activeTab.path ?? ''}>
        {activeTab.fileName}
      </span>
    {/if}
    {#if handlerStatus?.left}
      <span class="statusbar-item">{handlerStatus.left}</span>
    {/if}
    {#if isTextDocument}
      <span class="statusbar-item">
        {metrics.words}
        {t('statusBar.words')}
      </span>
      <span class="statusbar-item">
        {metrics.chars}
        {t('statusBar.chars')}
      </span>
      <span class="statusbar-item">
        {metrics.readTime}
        {t('statusBar.minRead')}
      </span>
    {/if}
  </div>

  <div class="statusbar-right">
    <button
      type="button"
      class="statusbar-item statusbar-ai-btn"
      onclick={handleInlinePrompt}
      title={t('statusBar.aiTooltip')}
    >
      <Codicon name="sparkle" size={13} />
      <span>{t('statusBar.aiButton')}</span>
    </button>
    {#if hostExtension.CreditsStatusBarComponent}
      {@const CreditsStatusBar = hostExtension.CreditsStatusBarComponent}
      <CreditsStatusBar />
    {/if}
    {#if isMarkdown}
      <span class="statusbar-item" title={t('editor.wysiwyg')}>{t('editor.wysiwyg')}</span>
    {/if}
    {#if handlerStatus?.right}
      <span class="statusbar-item">{handlerStatus.right}</span>
    {/if}
    <span class="statusbar-item">
      {showLineNumbersIndicator ? t('statusBar.lineNumbersShort') : ''}
    </span>
    <button
      class="statusbar-item"
      onclick={handleToggleAutoSave}
      title={settings.autoSave ? t('statusBar.autoSaveOn') : t('statusBar.autoSaveOff')}
    >
      {settings.autoSave ? t('statusBar.auto') : t('statusBar.manual')}
    </button>
    <button
      class="statusbar-item"
      onclick={handleToggleColorScheme}
      title={t('statusBar.toggleColorScheme')}
    >
      <Codicon name={scheme === 'dark' ? 'moon' : 'sun'} size={13} />
    </button>
    <!-- Document accent indicator dots -->
    <span class="statusbar-item statusbar-accents" title={t(accentLabelKey[accent])}>
      {#each accentList as a}
        <span
          class="accent-dot"
          class:accent-dot-active={a === accent}
          style={dotStyle(a)}
          onclick={(e) => {
            e.stopPropagation();
            setDocumentAccent(a);
          }}
          role="button"
          tabindex="-1"
          aria-label={t(accentLabelKey[a])}
        ></span>
      {/each}
    </span>
    <span class="statusbar-item">{encodingLabel}</span>
    <span class="statusbar-item">{fileTypeLabel}</span>
  </div>
</footer>

<style>
  .statusbar-path {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .statusbar-accents {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 1px 4px;
    cursor: default;
  }

  .accent-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    opacity: 0.35;
    cursor: pointer;
    transition:
      opacity 0.15s,
      transform 0.15s;
    flex-shrink: 0;
  }

  .accent-dot:hover {
    opacity: 0.7;
    transform: scale(1.25);
  }

  .accent-dot-active {
    opacity: 1 !important;
    transform: scale(1.15);
    box-shadow:
      0 0 0 1px var(--wb-statusbar-background),
      0 0 0 1.5px currentColor;
  }

  .statusbar-error {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    background: var(--wb-error-background, #fef2f2);
    color: var(--wb-error-foreground, #b91c1c);
    border-bottom: 1px solid var(--wb-error-border, #fecaca);
    font-size: 12px;
  }

  .statusbar-ai-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    cursor: pointer;
    font-size: 11px;
    font-family: inherit;
    color: inherit;
    padding: 0 6px;
    border-radius: 3px;
    font-weight: 500;
  }

  .statusbar-error-dismiss {
    margin-left: auto;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
  }
</style>
