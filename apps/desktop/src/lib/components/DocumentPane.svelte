<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ensureInitialized,
    ensureTabContentLoaded,
    reconcileActiveTabId,
    isDocumentModelInitialized,
    isTabContentLoading,
    tabNeedsContentLoad,
    getTabs,
    getActiveTabId,
    docUi,
  } from '../stores/doc-model.svelte';
  import { resolveHandler } from '@nexus-note/document-core';
  import { MarkdownPool } from '@nexus-note/handlers/markdown';
  import UnsupportedViewer from './UnsupportedViewer.svelte';
  import ExternalChangeBanner from './ExternalChangeBanner.svelte';
  import I18nBridge from '../ui/I18nBridge.svelte';
  import { getI18nTick } from '../stores/i18n.svelte';
  import { t } from '@nexus-note/i18n';
  import { journalWarn } from '@nexus-note/logger';

  /**
   * Read via class `$state` fields + revision. Getter-wrapper `$state` did not
   * invalidate this pane after explorer opens; a stale one-tab snapshot then
   * wrote back and the editor stayed on the first file.
   */
  const revision = $derived(docUi.revision);
  const tabs = $derived.by(() => {
    void revision;
    return getTabs();
  });
  const activeTabId = $derived.by(() => {
    void revision;
    return getActiveTabId();
  });
  const activeTab = $derived(tabs.find((t) => t.id === activeTabId) ?? null);
  const handler = $derived(activeTab ? resolveHandler(activeTab.kind) : null);
  const viewerComponent = $derived(handler?.ViewerComponent ?? null);
  const isMarkdownActive = $derived(
    activeTab?.kind.family === 'text' && activeTab?.kind.subtype === 'markdown',
  );
  // Pooled Markdown tabs stay mounted (hidden) across switches to preserve
  // undo/caret/scroll. The pool manages its own per-tab loading — it must
  // NOT sit behind the contentLoading gate or every load flash would evict
  // all pooled handles.
  const mdTabs = $derived(
    tabs.filter((t) => t.kind.family === 'text' && t.kind.subtype === 'markdown'),
  );

  /**
   * Only block on real content load. Do not unmount a viewer that already has
   * text — flipping the loading flag remounts MarkdownViewer and blanks the page.
   */
  const contentLoading = $derived(
    activeTab
      ? (tabNeedsContentLoad(activeTab) || isTabContentLoading(activeTab.id)) &&
          !(activeTab.text && activeTab.text.length > 0)
      : false,
  );

  const viewerKey = $derived(
    activeTab
      ? `${activeTab.id}:${activeTab.path ?? 'untitled'}:${activeTab.kind.family}/${activeTab.kind.subtype}:${getI18nTick()}`
      : 'none',
  );

  let prevTabId = $state<string | null>(null);
  let initDone = $state(false);

  onMount(() => {
    void ensureInitialized().then(() => {
      initDone = true;
      if (!getActiveTabId() && getTabs().length > 0) {
        reconcileActiveTabId();
      }
    });
  });

  $effect(() => {
    if (!initDone || tabs.length === 0) return;
    const storeId = getActiveTabId();
    if (storeId && tabs.some((t) => t.id === storeId)) return;
    if (!activeTabId || !activeTab) {
      reconcileActiveTabId();
    }
  });

  $effect(() => {
    const tab = activeTab;
    if (tab?.id) {
      void ensureTabContentLoaded(tab.id);
    }
  });

  /** Detect store vs pane mismatch (the intermittent open bug signature). */
  $effect(() => {
    const storeId = getActiveTabId();
    const paneId = activeTab?.id ?? null;
    if (storeId && paneId && storeId !== paneId) {
      journalWarn('tab.pane_mismatch', {
        storeActiveTabId: storeId,
        paneActiveTabId: paneId,
        tabCount: tabs.length,
        revision,
      });
    }
  });

  /** Only run handler lifecycle when the active tab *id* changes — not on every text edit. */
  $effect(() => {
    const tab = activeTab;
    const tabId = tab?.id ?? null;
    const h = handler;

    if (prevTabId !== tabId) {
      if (prevTabId) {
        const prevTab = tabs.find((t) => t.id === prevTabId);
        if (prevTab) {
          resolveHandler(prevTab.kind)?.onDeactivate?.(prevTab);
        }
      }
      if (tab && h?.onActivate) {
        h.onActivate(tab);
      }
      prevTabId = tabId;
    }
  });
</script>

<div class="document-pane">
  {#if activeTab}
    <ExternalChangeBanner tab={activeTab} />
  {/if}
  {#if !activeTab}
    <I18nBridge>
      {#if !initDone || !isDocumentModelInitialized()}
        <div class="empty-state">{t('editor.loading')}</div>
      {:else if tabs.length > 0}
        <div class="empty-state">{t('editor.loading')}</div>
      {:else}
        <div class="empty-state">{t('editor.empty')}</div>
      {/if}
    </I18nBridge>
  {:else if isMarkdownActive && activeTab}
    <MarkdownPool tabs={mdTabs} activeTabId={activeTab.id} />
  {:else if contentLoading}
    <I18nBridge>
      <div class="empty-state">{t('editor.loading')}</div>
    </I18nBridge>
  {:else if viewerComponent}
    <I18nBridge>
      {#key viewerKey}
        {@const Viewer = viewerComponent}
        <Viewer tab={activeTab} />
      {/key}
    </I18nBridge>
  {:else}
    <I18nBridge>
      <UnsupportedViewer tab={activeTab} />
    </I18nBridge>
  {/if}
</div>

<style>
  .document-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
    min-height: 0;
  }

  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    color: var(--text-muted, #888);
    font-size: 14px;
  }
</style>
