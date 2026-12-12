<script lang="ts">
  /**
   * Breadcrumb — VS Code-style path breadcrumb showing:
   *   workspace folder > file name > current heading (H1)
   */

  import { getTabs, getActiveTabId, docUi } from '../stores/doc-model.svelte';
  import { outlineState } from '../stores/outline.svelte';
  import { getCurrentWorkspace } from '../stores/file-system.svelte';
  import { supportsOutline } from '@nexus-note/document-core';
  import { isAgentReviewTab } from '../agent/review-tab';
  import { getActiveReviewFile } from '../stores/agent-review.svelte';
  import { t } from '@nexus-note/i18n';

  const activeTab = $derived.by(() => {
    void docUi.revision;
    return getTabs().find((t) => t.id === getActiveTabId()) ?? null;
  });

  // 单工作区：面包屑只回显 current（与顶部下拉同源），不再按文件反查多区
  const workspaceLabel = $derived(getCurrentWorkspace()?.label ?? null);

  const outlineItems = $derived(outlineState.items);

  const currentHeading = $derived.by(() => {
    const tab = activeTab;
    if (!tab || !supportsOutline(tab.kind)) return null;
    const items = outlineItems;
    if (items.length === 0) return null;
    return items.find((item) => item.level === 1) ?? items[0];
  });

  const activeReviewFile = $derived(getActiveReviewFile());

  const reviewFileName = $derived.by(() => {
    const path = activeReviewFile?.path;
    if (!path) return null;
    return path.replace(/\\/g, '/').split('/').pop() ?? path;
  });

  const sep = $derived(t('breadcrumb.separator'));
</script>

<div
  class="breadcrumb"
  style="background: var(--wb-editor-background); border-bottom: 1px solid var(--wb-border);"
>
  {#if activeTab && isAgentReviewTab(activeTab)}
    <span class="breadcrumb-item breadcrumb-review">{t('breadcrumb.agentReview')}</span>
    {#if reviewFileName}
      <span class="breadcrumb-sep">{sep}</span>
      <span class="breadcrumb-item">{reviewFileName}</span>
    {/if}
  {:else}
    {#if workspaceLabel}
      <span class="breadcrumb-item">{workspaceLabel}</span>
      <span class="breadcrumb-sep">{sep}</span>
    {/if}
    {#if activeTab}
      <span class="breadcrumb-item">{activeTab.fileName}</span>
    {/if}
    {#if currentHeading}
      <span class="breadcrumb-sep">{sep}</span>
      <span class="breadcrumb-item breadcrumb-heading" title={currentHeading.text}>
        {currentHeading.text}
      </span>
    {/if}
  {/if}
</div>

<style>
  .breadcrumb {
    display: flex;
    align-items: center;
    height: 24px;
    padding: 0 12px;
    font-size: 12px;
    flex-shrink: 0;
    gap: 2px;
    opacity: 0.65;
    user-select: none;
  }

  .breadcrumb-item {
    color: var(--wb-sidebar-foreground);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 200px;
  }

  .breadcrumb-review {
    color: var(--wb-accent, #007acc);
    font-weight: 600;
  }

  .breadcrumb-heading {
    color: var(--wb-accent);
    opacity: 0.8;
  }

  .breadcrumb-sep {
    color: var(--wb-sidebar-foreground);
    opacity: 0.35;
    margin: 0 2px;
  }
</style>
