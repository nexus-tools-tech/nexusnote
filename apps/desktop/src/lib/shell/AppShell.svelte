<script lang="ts">
  /**
   * AppShell — root layout component.
   *
   * Replaces the old App.svelte monolithic layout with a VS Code-style shell:
   *   TitleBar → Workbench (ActivityBar + PrimarySidebar + EditorGroup + AiSidePanel) → StatusBar
   *
   * Modals are rendered via ModalHost as a portal at the top level.
   */

  import TitleBar from './TitleBar.svelte';
  import ActivityBar from './ActivityBar.svelte';
  import PrimarySidebar from './PrimarySidebar.svelte';
  import EditorGroup from './EditorGroup.svelte';
  import AiSidePanel from './AiSidePanel.svelte';
  import StatusBar from './StatusBar.svelte';
  import ModalHost from './ModalHost.svelte';
  import I18nBridge from '../ui/I18nBridge.svelte';
  import { t } from '@nexus-note/i18n';
  import InlineAiPrompt from '../components/ai/InlineAiPrompt.svelte';
  import InlineAiReviewBar from '../components/ai/InlineAiReviewBar.svelte';
  import {
    getSidebarVisible,
    getActiveSidebarView,
    setActiveSidebarView,
  } from '../stores/ui.svelte';
  import { getActiveTab } from '../stores/doc-model.svelte';
  import { supportsOutline, supportsFrontmatter } from '@nexus-note/document-core';
  import { getAiPanelOpen } from '../stores/ai-panel.svelte';
  import {
    getCommandPaletteOpen,
    closeCommandPalette,
    getPreferencesOpen,
    closePreferences,
    getExportOpen,
    closeExport,
    getSnapshotsOpen,
    closeSnapshots,
    getKeyboardShortcutsOpen,
    closeKeyboardShortcuts,
    openCommandPalette,
    openPreferences,
    openExport,
    getUserError,
    clearUserError,
  } from '../stores/ui.svelte';
  import { handleInlineAiEscape } from '../ai/inline-completion';

  const isSidebarVisible = $derived(getSidebarVisible());
  const isAiPanelOpen = $derived(getAiPanelOpen());

  // ── Activity Bar state (from ui store) ─────────────────────────────
  const activeSidebarView = $derived(getActiveSidebarView());

  $effect(() => {
    const tab = getActiveTab();
    const view = activeSidebarView;
    if (!tab) return;
    if (view === 'frontmatter' && !supportsFrontmatter(tab.kind)) {
      setActiveSidebarView('explorer');
    } else if (view === 'outline' && !supportsOutline(tab.kind)) {
      setActiveSidebarView('explorer');
    }
  });

  // ── Modal state (driven by ui store) ───────────────────────────────
  const isCommandPaletteOpen = $derived(getCommandPaletteOpen());
  const isPreferencesOpen = $derived(getPreferencesOpen());
  const isExportOpen = $derived(getExportOpen());
  const isSnapshotOpen = $derived(getSnapshotsOpen());
  const isKeyboardShortcutsOpen = $derived(getKeyboardShortcutsOpen());
  const userError = $derived(getUserError());

  // ── Keyboard handler ─────────────────────────────────────────────────
  function handleKeydown(e: KeyboardEvent) {
    // Escape closes all modals (not handled by registry since it isn't a registered command)
    if (e.key === 'Escape') {
      if (handleInlineAiEscape()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      closeCommandPalette();
      closePreferences();
      closeExport();
      closeSnapshots();
      closeKeyboardShortcuts();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} oncontextmenu={(e) => e.preventDefault()} />

<div class="app-shell">
  <I18nBridge>
    <TitleBar onOpenCommandPalette={openCommandPalette} />
  </I18nBridge>

  <div class="workbench">
    <I18nBridge>
      <ActivityBar activeView={activeSidebarView} onSelectView={(v) => setActiveSidebarView(v)} />

      {#if isSidebarVisible}
        <PrimarySidebar activeView={activeSidebarView} />
      {/if}
    </I18nBridge>

    <div class="workbench-main">
      <EditorGroup />
    </div>

    {#if isAiPanelOpen}
      <I18nBridge>
        <AiSidePanel />
      </I18nBridge>
    {/if}
  </div>

  <I18nBridge>
    <StatusBar
      onOpenCommandPalette={openCommandPalette}
      onOpenPreferences={openPreferences}
      onOpenExport={openExport}
    />
  </I18nBridge>
</div>

<I18nBridge>
  <InlineAiPrompt />
  <InlineAiReviewBar />
</I18nBridge>

{#if userError}
  <I18nBridge>
    <div class="user-error-banner" role="alert">
      <span>{userError}</span>
      <button type="button" onclick={() => clearUserError()} aria-label={t('common.close')}
        >×</button
      >
    </div>
  </I18nBridge>
{/if}

<!-- Modals (portaled via ModalHost) -->
<ModalHost
  {isCommandPaletteOpen}
  onCloseCommandPalette={closeCommandPalette}
  {isPreferencesOpen}
  onClosePreferences={closePreferences}
  {isExportOpen}
  onCloseExport={closeExport}
  {isSnapshotOpen}
  {isKeyboardShortcutsOpen}
  onCloseKeyboardShortcuts={closeKeyboardShortcuts}
/>

<style>
  .user-error-banner {
    position: fixed;
    top: 48px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 5000;
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: min(640px, calc(100vw - 32px));
    padding: 10px 14px;
    border-radius: 8px;
    background: var(--wb-error-background, #7f1d1d);
    color: var(--wb-error-foreground, #fecaca);
    border: 1px solid var(--wb-error-border, #fca5a5);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    font-size: 14px;
  }

  .user-error-banner button {
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 18px;
    line-height: 1;
  }
</style>
