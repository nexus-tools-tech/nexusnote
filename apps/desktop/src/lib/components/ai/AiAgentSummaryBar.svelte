<script lang="ts">
  import type { PatchFileProposal } from '@nexus-note/ai';
  import { t } from '@nexus-note/i18n';
  import Codicon from '../../ui/Codicon.svelte';

  interface Props {
    visible: boolean;
    files: PatchFileProposal[];
    canRedo?: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onReview: () => void;
  }

  let { visible, files, canRedo = false, onUndo, onRedo, onReview }: Props = $props();
  let expanded = $state(false);

  const fileCount = $derived(files.length);
  const summaryLabel = $derived(
    fileCount === 1 ? t('ai.summary.fileCountOne') : t('ai.summary.fileCount', { count: fileCount }),
  );

  function fileName(path: string): string {
    const parts = path.replace(/\\/g, '/').split('/');
    return parts[parts.length - 1] || path;
  }
</script>

{#if visible && (fileCount > 0 || canRedo)}
  <div class="summary-bar">
    {#if fileCount > 0}
      <button
        type="button"
        class="summary-toggle"
        onclick={() => (expanded = !expanded)}
        aria-expanded={expanded}
      >
        <Codicon name={expanded ? 'chevron-down' : 'chevron-right'} size={14} />
        <span class="summary-label">{summaryLabel}</span>
      </button>

      {#if expanded}
        <ul class="file-list">
          {#each files as file (file.path)}
            <li class="file-item" title={file.path}>{fileName(file.path)}</li>
          {/each}
        </ul>
      {/if}
    {/if}

    <div class="summary-actions" class:only-redo={fileCount === 0 && canRedo}>
      {#if fileCount > 0}
        <button type="button" class="action-btn" onclick={onUndo}>{t('ai.summary.undo')}</button>
      {/if}
      <button type="button" class="action-btn" disabled={!canRedo} onclick={onRedo}>{t('ai.summary.redo')}</button>
      {#if fileCount > 0}
        <button type="button" class="action-btn primary" onclick={onReview}>{t('ai.summary.review')}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .summary-bar {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-top: 1px solid color-mix(in srgb, var(--wb-border, #3c3c3c) 70%, transparent);
    background: color-mix(in srgb, var(--wb-input-background, #252526) 60%, var(--wb-editor-background, #1e1e1e));
    font-size: 12px;
  }

  .summary-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 4px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
  }

  .summary-toggle:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
  }

  .summary-label {
    opacity: 0.9;
  }

  .file-list {
    flex: 1 1 100%;
    margin: 0;
    padding: 0 0 0 20px;
    list-style: none;
    max-height: 96px;
    overflow-y: auto;
  }

  .file-item {
    padding: 2px 0;
    font-family: var(--font-mono);
    font-size: 11px;
    opacity: 0.8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .summary-actions {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .summary-actions.only-redo {
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
  }

  .action-btn {
    padding: 3px 10px;
    border-radius: 4px;
    border: 1px solid color-mix(in srgb, var(--wb-border, #3c3c3c) 80%, transparent);
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 11px;
    cursor: pointer;
    line-height: 1.4;
  }

  .action-btn:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
  }

  .action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .action-btn:disabled:hover {
    background: transparent;
  }

  .action-btn.primary {
    border-color: transparent;
    background: color-mix(in srgb, var(--wb-accent, #0e639c) 85%, #000);
    color: #fff;
  }

  .action-btn.primary:hover {
    filter: brightness(1.08);
  }
</style>
