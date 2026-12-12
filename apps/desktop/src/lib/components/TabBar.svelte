<script lang="ts">
  /**
   * Multi-tab bar — editor group tab strip (matches AI side panel tab style).
   */

  import TabList from '../ui/TabList.svelte';
  import TabContextMenu from './TabContextMenu.svelte';
  import {
    switchTab,
    closeTabWithConfirm,
    getTabConflict,
    getConflictsSnapshot,
    getTabExternalNotice,
    getExternalNoticesSnapshot,
    isTabLoading,
    getTabs,
    getActiveTabId,
    docUi,
  } from '../stores/doc-model.svelte';
  import { closeAgentReview } from '../stores/agent-review.svelte';
  import { isAgentReviewTab } from '../agent/review-tab';
  import type { TabState } from '../stores/doc-model.svelte';

  const revision = $derived(docUi.revision);
  const mappedTabs = $derived.by(() => {
    void revision;
    getConflictsSnapshot();
    getExternalNoticesSnapshot();
    return getTabs().map((t: TabState) => {
      const notice = getTabExternalNotice(t);
      return {
        id: t.id,
        label: t.fileName,
        dirty: t.dirty,
        conflict: notice?.kind === 'conflict' || getTabConflict(t) != null,
        externalModified: notice?.kind === 'modified',
        loading: isTabLoading(t.id),
      };
    });
  });

  const currentActiveId = $derived.by(() => {
    void revision;
    return getActiveTabId();
  });

  function handleSelect(id: string) {
    switchTab(id);
  }

  let contextMenu = $state<{ x: number; y: number; tabId: string } | null>(null);

  function handleContextMenu(e: MouseEvent, id: string) {
    contextMenu = { x: e.clientX, y: e.clientY, tabId: id };
  }

  function handleCloseContextMenu() {
    contextMenu = null;
  }

  async function handleClose(id: string) {
    const tab = getTabs().find((t) => t.id === id);
    if (tab && isAgentReviewTab(tab)) {
      closeAgentReview();
      return;
    }
    await closeTabWithConfirm(id);
  }
</script>

<div
  class="tab-bar editor-tab-strip"
  oncontextmenu={(e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.classList.contains('tab-bar') || target.classList.contains('tab-list'))) {
      if (currentActiveId) {
        handleContextMenu(e, currentActiveId);
      }
    }
  }}
>
  <TabList
    tabs={mappedTabs}
    activeId={currentActiveId ?? ''}
    onSelect={handleSelect}
    showClose={true}
    onClose={handleClose}
    onContextMenu={handleContextMenu}
  />
  {#if contextMenu}
    <TabContextMenu
      x={contextMenu.x}
      y={contextMenu.y}
      tabId={contextMenu.tabId}
      onClose={handleCloseContextMenu}
    />
  {/if}
</div>

<style>
  .tab-bar {
    display: flex;
    align-items: stretch;
    min-height: 36px;
    height: 36px;
    flex-shrink: 0;
    overflow-x: auto;
    overflow-y: hidden;
    background: var(--wb-panel-background, var(--wb-tab-strip-background, #f3f3f3));
    border-bottom: 1px solid var(--wb-border, #e5e5e5);
  }

  .tab-bar :global(.tab-list) {
    display: flex;
    align-items: stretch;
    height: 100%;
    border-bottom: none;
    gap: 0;
    padding: 0;
  }

  .tab-bar :global(.tab-item) {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    min-height: 36px;
    padding: 0 8px 0 12px;
    margin: 0;
    border: none;
    border-right: 1px solid var(--wb-panel-border, var(--wb-border, #e5e5e5));
    border-radius: 0;
    font-size: 13px;
    font-weight: 400;
    line-height: 1;
    background: var(--wb-panel-background, var(--wb-tab-strip-background, #f3f3f3));
    color: var(--wb-tab-inactive-foreground, #969696);
    opacity: 1;
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    transition:
      background 0.12s,
      color 0.12s;
  }

  .tab-bar :global(.tab-item:hover:not(.active)) {
    background: var(--wb-list-hover-background, #e8e8e8);
    color: var(--wb-editor-foreground, #333333);
  }

  .tab-bar :global(.tab-item.active) {
    background: var(--wb-editor-background, #ffffff);
    color: var(--wb-editor-foreground, #333333);
    box-shadow: inset 0 2px 0 0 var(--wb-accent, #007acc);
    border-bottom: none;
  }

  .tab-bar :global(.tab-item.with-close) {
    padding-right: 6px;
  }

  .tab-bar :global(.tab-label) {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }

  .tab-bar :global(.tab-close) {
    opacity: 0;
    width: 18px;
    height: 18px;
    border-radius: 3px;
  }

  .tab-bar :global(.tab-item:hover .tab-close),
  .tab-bar :global(.tab-item.active .tab-close) {
    opacity: 0.55;
  }

  .tab-bar :global(.tab-close:hover) {
    opacity: 1 !important;
    background: color-mix(in srgb, var(--wb-border, #ccc) 60%, transparent);
  }
</style>
