<script lang="ts">
  /**
   * OutlineView — document outline sidebar (Markdown headings / PDF bookmarks).
   */

  import { getActiveTab, updateViewerState } from '../stores/doc-model.svelte';
  import { resolveHandler } from '@nexus-note/document-core';
  import type { OutlineItem } from '@nexus-note/document-core';
  import { outlineState, scrollToHeading } from '../stores/outline.svelte';
  import { getEditorHandle } from '../stores/editor-view.svelte';
  import { t } from '@nexus-note/i18n';

  const activeTab = $derived(getActiveTab());

  const outlineItems = $derived.by((): OutlineItem[] => {
    const tab = activeTab;
    if (!tab) return [];
    // Markdown: prefer the live PM outline (outlineState is driven by
    // handle.getOutline()); fall back to the text cold-start when the
    // editor is not mounted yet. Other types use their handler outline.
    if (tab.kind.family === 'text' && tab.kind.subtype === 'markdown') {
      if (outlineState.items.length > 0) {
        return outlineState.items.map((item) => ({
          id: item.id,
          title: item.text,
          level: item.level,
        }));
      }
    }
    const handler = resolveHandler(tab.kind);
    if (handler?.getOutline) {
      return handler.getOutline(tab);
    }
    if (tab.kind.family === 'text' && tab.kind.subtype === 'markdown') {
      return outlineState.items.map((item) => ({
        id: item.id,
        title: item.text,
        level: item.level,
      }));
    }
    return [];
  });

  const editorView = $derived(getEditorHandle());

  function handleItemClick(item: OutlineItem) {
    const tab = activeTab;
    if (!tab) return;
    if (item.page != null) {
      updateViewerState(tab.id, { page: Math.max(0, item.page - 1) });
      return;
    }
    scrollToHeading(editorView, item.id);
  }
</script>

<div class="outline-view">
  {#if outlineItems.length === 0}
    <div class="empty-state">
      <p>{t('sidebar.noHeadings')}</p>
      <p class="hint">{t('sidebar.noHeadingsHint')}</p>
    </div>
  {:else}
    <div class="outline-list">
      {#each outlineItems as item (item.id)}
        <button
          class="outline-item"
          style="padding-left: {12 + (item.level - 1) * 16}px;"
          onclick={() => handleItemClick(item)}
        >
          {#if item.page != null}
            <span class="outline-level">P{item.page}</span>
          {:else}
            <span class="outline-level">H{item.level}</span>
          {/if}
          <span class="outline-text">{item.title}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .outline-view {
    padding: 4px 0;
  }

  .outline-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0 4px;
  }

  .outline-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 8px;
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 13px;
    cursor: pointer;
    border-radius: 4px;
    text-align: left;
    width: 100%;
    transition: background 0.1s;
  }

  .outline-item:hover {
    background: var(--wb-list-hover-background);
  }

  .outline-level {
    font-size: 10px;
    font-weight: 700;
    color: var(--wb-accent);
    min-width: 20px;
    opacity: 0.6;
  }

  .outline-text {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .empty-state {
    text-align: center;
    padding: 24px 12px;
    font-size: 12px;
    opacity: 0.5;
  }

  .hint {
    font-size: 11px;
    opacity: 0.35;
    margin-top: 4px;
  }
</style>
