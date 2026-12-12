<script lang="ts">
  /**
   * Snapshot Timeline 鈥?version history browser.
   *
   * Phase 4 feature: shows a timeline of pre-save document snapshots
   * that users can browse, preview, and restore.
   *
   * Integrates with the Rust SnapshotStore for persistence.
   */

  import { onMount } from 'svelte';
  import {
    getSnapshots,
    getIsLoading,
    getPreviewContent,
    getSelectedSnapshot,
    getError,
    loadSnapshots,
    restoreSnapshot,
    deleteSnapshot,
    previewSnapshot,
    clearPreview,
    closePanel,
  } from '../stores/snapshots.svelte';
  import { getPath, getText, updateText } from '../stores/doc-model.svelte';
  import { getEditorHandle } from '../stores/editor-view.svelte';
  import { t, formatDateTime, formatBytes, getLocale } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';

  const snapshots = $derived(getSnapshots());
  const isLoading = $derived(getIsLoading());
  const previewContent = $derived(getPreviewContent());
  const selectedSnapshot = $derived(getSelectedSnapshot());
  const error = $derived(getError());
  const docPath = $derived(getPath());

  let confirmDeleteId = $state<number | null>(null);
  let restoreSuccess = $state(false);

  function formatDate(iso: string): string {
    try {
      return formatDateTime(new Date(iso), getLocale());
    } catch {
      return iso;
    }
  }

  function formatSize(bytes: number): string {
    return formatBytes(bytes, getLocale());
  }

  async function handleRestore(id: number) {
    const content = await restoreSnapshot(id);
    if (content !== null) {
      // Apply to editor
      const handle = getEditorHandle();
      if (handle?.setMarkdown) {
        handle.setMarkdown(content);
      }
      updateText(content);
      restoreSuccess = true;
      clearPreview();
      setTimeout(() => {
        restoreSuccess = false;
      }, 3000);
    }
  }

  async function handleDelete(id: number) {
    await deleteSnapshot(id);
    confirmDeleteId = null;
  }

  function handlePreview(id: number) {
    previewSnapshot(id);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="overlay"
  onclick={closePanel}
  onkeydown={(e) => {
    if (e.key === 'Escape') closePanel();
  }}
  role="dialog"
  aria-modal="true"
  aria-label={t('snapshot.title')}
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="modal" onclick={(e) => e.stopPropagation()}>
    <div class="modal-header">
      <h2><Codicon name="clipboard" size={16} /> {t('snapshot.title')}</h2>
      <div class="header-actions">
        <button
          class="refresh-btn"
          onclick={() => {
            if (docPath) loadSnapshots(docPath);
          }}
          disabled={isLoading}
        >
          {isLoading ? t('common.loading') : t('snapshot.refresh')}
        </button>
        <button class="close-btn" onclick={closePanel}><Codicon name="close" size={14} /></button>
      </div>
    </div>

    <div class="modal-body">
      {#if error}
        <div class="error-banner">{error}</div>
      {/if}

      {#if restoreSuccess}
        <div class="success-banner">
          <Codicon name="check-circle" size={14} />
          {t('snapshot.restoredSuccess')}
        </div>
      {/if}

      <div class="layout">
        <!-- Snapshot list -->
        <div class="sidebar-panel">
          <div class="panel-title">
            {t('snapshot.savedVersions')}
            <span class="count-badge">{snapshots.length}</span>
          </div>

          {#if isLoading && snapshots.length === 0}
            <div class="loading-state">{t('snapshot.loading')}</div>
          {:else if snapshots.length === 0}
            <div class="empty-state">
              <p>{t('snapshot.empty')}</p>
              <p class="hint">{t('snapshot.emptyHint')}</p>
            </div>
          {:else}
            <div class="snapshot-list">
              {#each snapshots as snap}
                <button
                  class="snapshot-item"
                  class:selected={selectedSnapshot?.id === snap.id}
                  onclick={() => handlePreview(snap.id)}
                >
                  <div class="snapshot-header">
                    <span class="snapshot-label">{snap.label || t('snapshot.autosave')}</span>
                    <span class="snapshot-date">{formatDate(snap.created_at)}</span>
                  </div>
                  <div class="snapshot-meta">
                    <span><Codicon name="ruler" size={12} /> {formatSize(snap.size_bytes)}</span>
                    <span><Codicon name="key" size={12} /> {snap.content_hash.slice(0, 8)}</span>
                  </div>
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Preview panel -->
        <div class="preview-panel">
          <div class="panel-title">
            {t('snapshot.preview')}
            {#if selectedSnapshot}
              <span class="preview-actions">
                <button
                  class="action-btn restore-btn"
                  onclick={() => handleRestore(selectedSnapshot.id)}
                  title={t('snapshot.restore')}
                  ><Codicon name="rewind" size={14} /> {t('snapshot.restore')}</button
                >
                <button
                  class="action-btn delete-btn"
                  onclick={() => (confirmDeleteId = selectedSnapshot.id)}
                  title={t('snapshot.delete')}
                  ><Codicon name="trash" size={14} /> {t('snapshot.delete')}</button
                >
              </span>
            {/if}
          </div>

          {#if previewContent !== null && selectedSnapshot}
            <div class="diff-meta">
              <span
                >{t('snapshot.metaLabel')}:
                <strong>{selectedSnapshot.label || t('snapshot.none')}</strong></span
              >
              <span
                >{t('snapshot.metaSaved')}:
                <strong>{formatDate(selectedSnapshot.created_at)}</strong></span
              >
              <span
                >{t('snapshot.metaSize')}:
                <strong>{formatSize(selectedSnapshot.size_bytes)}</strong></span
              >
            </div>
            <pre class="preview-content"><code
                >{previewContent.slice(0, 5000)}{previewContent.length > 5000 ? '...' : ''}</code
              ></pre>
          {:else}
            <div class="empty-preview">
              <p>{t('snapshot.selectToPreview')}</p>
            </div>
          {/if}
        </div>
      </div>
    </div>

    <div class="modal-footer">
      <span class="footer-hint"
        ><Codicon name="lightbulb" size={12} /> {t('snapshot.footerHint')}</span
      >
      <button class="btn-secondary" onclick={closePanel}>{t('common.close')}</button>
    </div>
  </div>
</div>

<!-- Delete confirmation dialog -->
{#if confirmDeleteId !== null}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="confirm-overlay" onclick={() => (confirmDeleteId = null)}>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="confirm-dialog" onclick={(e) => e.stopPropagation()}>
      <h3>{t('snapshot.deleteConfirm')}</h3>
      <p>{t('snapshot.deleteConfirmDesc')}</p>
      <div class="confirm-actions">
        <button class="btn-secondary" onclick={() => (confirmDeleteId = null)}
          >{t('common.cancel')}</button
        >
        <button
          class="btn-danger"
          onclick={() => {
            if (confirmDeleteId !== null) void handleDelete(confirmDeleteId);
          }}>{t('snapshot.delete')}</button
        >
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(0, 0, 0, 0.35);
  }

  .modal {
    width: min(90vw, 900px);
    height: min(85vh, 600px);
    background: var(--wb-editor-background);
    border: 1px solid var(--wb-border);
    border-radius: 12px;
    box-shadow: 0 8px 40px rgba(0, 0, 0, 0.2);
    display: flex;
    flex-direction: column;
    animation: slide-up-subtle 0.18s ease-out;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--wb-border);
    flex-shrink: 0;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 16px;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .refresh-btn,
  .close-btn {
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 12px;
    cursor: pointer;
    padding: 4px 10px;
    border-radius: 4px;
    opacity: 0.6;
    transition: opacity 0.15s;
  }

  .refresh-btn:hover,
  .close-btn:hover {
    opacity: 1;
    background: var(--wb-border);
  }
  .refresh-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .modal-body {
    flex: 1;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .error-banner {
    padding: 8px 16px;
    background: #fef2f2;
    color: #991b1b;
    font-size: 12px;
    border-bottom: 1px solid #fecaca;
  }

  .success-banner {
    padding: 8px 16px;
    background: #f0fdf4;
    color: #166534;
    font-size: 12px;
    border-bottom: 1px solid #bbf7d0;
  }

  .layout {
    display: flex;
    flex: 1;
    overflow: hidden;
  }

  .sidebar-panel {
    width: 300px;
    min-width: 240px;
    border-right: 1px solid var(--wb-border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .panel-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    font-size: 11px;
    font-weight: 600;
    color: var(--wb-sidebar-foreground);
    border-bottom: 1px solid var(--wb-border);
    flex-shrink: 0;
  }

  .count-badge {
    background: var(--wb-accent);
    color: white;
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 8px;
    font-weight: 600;
  }

  .snapshot-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px;
  }

  .snapshot-item {
    display: block;
    width: 100%;
    padding: 8px 10px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    text-align: left;
    cursor: pointer;
    border-radius: 4px;
    margin-bottom: 2px;
    transition: background 0.1s;
  }

  .snapshot-item:hover {
    background: var(--wb-border);
  }
  .snapshot-item.selected {
    background: var(--wb-accent);
    color: white;
  }
  .snapshot-item.selected .snapshot-meta {
    color: rgba(255, 255, 255, 0.8);
  }

  .snapshot-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .snapshot-label {
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  .snapshot-date {
    font-size: 10px;
    opacity: 0.6;
    white-space: nowrap;
  }

  .snapshot-meta {
    display: flex;
    gap: 12px;
    font-size: 10px;
    opacity: 0.5;
    margin-top: 2px;
  }

  .preview-panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .preview-actions {
    display: flex;
    gap: 4px;
  }

  .action-btn {
    padding: 2px 8px;
    border: 1px solid var(--wb-border);
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 10px;
    border-radius: 4px;
    cursor: pointer;
    transition: background 0.1s;
  }

  .action-btn:hover {
    background: var(--wb-border);
  }

  .restore-btn:hover {
    border-color: var(--wb-accent);
    color: var(--wb-accent);
  }
  .delete-btn:hover {
    border-color: #ef4444;
    color: #ef4444;
  }

  .diff-meta {
    display: flex;
    gap: 16px;
    padding: 8px 14px;
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
    border-bottom: 1px solid var(--wb-border);
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .preview-content {
    flex: 1;
    overflow: auto;
    padding: 14px;
    margin: 0;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--wb-editor-foreground);
  }

  .empty-preview {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    color: var(--wb-sidebar-foreground);
    font-size: 12px;
    opacity: 0.5;
    padding: 20px;
    text-align: center;
  }

  .loading-state,
  .empty-state {
    padding: 24px 16px;
    text-align: center;
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.6;
  }

  .hint {
    font-size: 11px;
    opacity: 0.5;
    margin-top: 4px;
  }

  .modal-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10px 20px;
    border-top: 1px solid var(--wb-border);
    flex-shrink: 0;
  }

  .footer-hint {
    font-size: 11px;
    opacity: 0.4;
  }

  .btn-secondary {
    padding: 5px 14px;
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    background: transparent;
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
  }

  .btn-secondary:hover {
    background: var(--wb-border);
  }

  /* Delete confirmation */
  .confirm-overlay {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(0, 0, 0, 0.45);
  }

  .confirm-dialog {
    background: var(--wb-editor-background);
    border: 1px solid var(--wb-border);
    border-radius: 10px;
    padding: 24px;
    width: 360px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
  }

  .confirm-dialog h3 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  .confirm-dialog p {
    font-size: 12px;
    opacity: 0.7;
    margin: 0 0 16px;
  }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .btn-danger {
    padding: 5px 14px;
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    background: #ef4444;
    color: white;
    border: none;
  }

  .btn-danger:hover {
    background: #dc2626;
  }
</style>
