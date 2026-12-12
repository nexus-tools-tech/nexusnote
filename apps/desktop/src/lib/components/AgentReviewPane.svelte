<script lang="ts">
  import {
    closeAgentReview,
    getActiveReviewFile,
    getActiveReviewIndex,
    getReviewFiles,
    selectReviewFile,
  } from '../stores/agent-review.svelte';
  import { computeSplitDiff, countDiffStats } from '../diff/compute-diff';
  import { t } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';

  interface Props {
    onUndo: () => void;
  }

  let { onUndo }: Props = $props();

  const files = $derived(getReviewFiles());
  const activeFile = $derived(getActiveReviewFile());
  const activeIndex = $derived(getActiveReviewIndex());

  const splitDiff = $derived(
    activeFile ? computeSplitDiff(activeFile.before, activeFile.after) : [],
  );

  const stats = $derived(
    activeFile ? countDiffStats(activeFile.before, activeFile.after) : { added: 0, removed: 0 },
  );

  function fileName(path: string): string {
    const parts = path.replace(/\\/g, '/').split('/');
    return parts[parts.length - 1] || path;
  }

  function handleUndo(): void {
    onUndo();
    closeAgentReview();
  }
</script>

<div class="review-pane">
  <header class="review-header">
    <div class="review-title">
      <Codicon name="files" size={14} />
      <span class="review-label">{t('ai.review.title')}</span>
      {#if activeFile}
        <span class="review-file">{fileName(activeFile.path)}</span>
        <span class="review-stats">+{stats.added} -{stats.removed}</span>
      {/if}
    </div>
    <div class="review-actions">
      <button type="button" class="header-btn" onclick={handleUndo}>{t('ai.review.undoAll')}</button>
      <button type="button" class="header-btn icon" onclick={closeAgentReview} aria-label={t('ai.review.close')}>
        <Codicon name="close" size={14} />
      </button>
    </div>
  </header>

  {#if files.length > 1}
    <div class="file-tabs">
      {#each files as file, index (file.path)}
        <button
          type="button"
          class="file-tab"
          class:active={index === activeIndex}
          onclick={() => selectReviewFile(index)}
          title={file.path}
        >
          {fileName(file.path)}
        </button>
      {/each}
    </div>
  {/if}

  {#if activeFile}
    <div class="diff-header-row">
      <span class="diff-label">{t('ai.review.original')}</span>
      <span class="diff-label">{t('ai.review.modified')}</span>
    </div>
    <div class="diff-scroll">
      <div class="diff-content">
        {#each splitDiff as line, index (`${index}-${line.type}`)}
          <div class="diff-row">
            <div
              class="diff-cell"
              class:diff-add={line.type === 'add'}
              class:diff-remove={line.type === 'remove'}
              class:diff-same={line.type === 'same'}
            >
              <span class="diff-marker">{line.type === 'remove' ? '-' : ' '}</span>
              <span class="diff-text">{line.localText || '\u00A0'}</span>
            </div>
            <div
              class="diff-cell"
              class:diff-add={line.type === 'add'}
              class:diff-remove={line.type === 'remove'}
              class:diff-same={line.type === 'same'}
            >
              <span class="diff-marker">{line.type === 'add' ? '+' : ' '}</span>
              <span class="diff-text">{line.externalText || '\u00A0'}</span>
            </div>
          </div>
        {/each}
      </div>
    </div>
  {:else}
    <div class="empty">{t('ai.review.empty')}</div>
  {/if}
</div>

<style>
  .review-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--wb-editor-background, #1e1e1e);
  }

  .review-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--wb-border, #3c3c3c);
    background: var(--wb-titlebar-background, #252526);
  }

  .review-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    color: var(--wb-editor-foreground, #cccccc);
  }

  .review-label {
    font-weight: 600;
  }

  .review-file {
    font-family: var(--font-mono);
    opacity: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .review-stats {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--wb-sidebar-foreground, #9d9d9d);
  }

  .review-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .header-btn {
    padding: 4px 10px;
    border-radius: 4px;
    border: 1px solid var(--wb-border, #3c3c3c);
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 11px;
    cursor: pointer;
  }

  .header-btn:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
  }

  .header-btn.icon {
    padding: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .file-tabs {
    display: flex;
    gap: 2px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--wb-border, #3c3c3c);
    overflow-x: auto;
  }

  .file-tab {
    padding: 4px 10px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--wb-sidebar-foreground, #9d9d9d);
    font-size: 11px;
    font-family: var(--font-mono);
    cursor: pointer;
    white-space: nowrap;
  }

  .file-tab:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
    color: var(--wb-editor-foreground, #cccccc);
  }

  .file-tab.active {
    background: color-mix(in srgb, var(--wb-accent, #0e639c) 20%, transparent);
    color: var(--wb-editor-foreground, #cccccc);
  }

  .diff-header-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    padding: 6px 12px;
    font-size: 11px;
    font-weight: 600;
    color: var(--wb-sidebar-foreground, #9d9d9d);
    border-bottom: 1px solid var(--wb-border, #3c3c3c);
    background: var(--wb-titlebar-background, #252526);
  }

  .diff-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .diff-content {
    font-family: var(--vscode-editor-font-family, var(--font-mono));
    font-size: 12px;
    line-height: 1.45;
  }

  .diff-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
  }

  .diff-cell {
    display: flex;
    gap: 6px;
    padding: 0 8px;
    min-height: 18px;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .diff-marker {
    flex-shrink: 0;
    width: 12px;
    opacity: 0.55;
    user-select: none;
  }

  .diff-text {
    flex: 1;
    min-width: 0;
  }

  .diff-same {
    opacity: 0.75;
  }

  .diff-add {
    background: var(--syntax-diff-add-bg, rgba(34, 197, 94, 0.12));
  }

  .diff-remove {
    background: var(--syntax-diff-del-bg, rgba(248, 81, 73, 0.12));
  }

  .empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--wb-sidebar-foreground, #9d9d9d);
    font-size: 13px;
  }
</style>
