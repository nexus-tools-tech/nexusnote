<script lang="ts">
  /**
   * Conflict Resolution Dialog 鈥?enhanced with side-by-side diff view (P2-6).
   * Part of the atomic save conflict detection flow (technical doc 搂5.2).
   */

  import { invoke } from '@nexus-note/ipc';
  import type { DocumentOpenResult, ConflictInfo } from '@nexus-note/ipc';
  import {
    getConflict,
    getText,
    getPath,
    keepLocal,
    acceptExternal,
    dismissConflict,
  } from '../stores/doc-model.svelte';
  import { t, formatDateTime, getLocale } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';

  const conflict = $derived(getConflict());
  const localText = $derived(getText());
  const filePath = $derived(getPath());

  let externalText = $state<string | null>(null);
  let fetchedPath = $state<string | null>(null);
  let isLoadingExternal = $state(false);
  let showDiff = $state(false);
  let diffViewMode = $state<'unified' | 'split'>('split');

  // Fetch external content when dialog opens or active path changes
  $effect(() => {
    if (conflict && filePath && (fetchedPath !== filePath || externalText === null) && !isLoadingExternal) {
      isLoadingExternal = true;
      fetchedPath = filePath;
      invoke<DocumentOpenResult>('open_document', { path: filePath })
        .then((payload) => {
          externalText = payload.content ?? '';
          showDiff = true;
        })
        .catch(() => {
          externalText = null;
        })
        .finally(() => {
          isLoadingExternal = false;
        });
    }
  });

  // Reset when dialog closes
  $effect(() => {
    if (!conflict) {
      externalText = null;
      fetchedPath = null;
      showDiff = false;
    }
  });

  // 鈹€鈹€ Diff computation 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  interface DiffLine {
    type: 'same' | 'add' | 'remove';
    localText: string;
    externalText: string;
  }

  function computeSplitDiff(a: string, b: string): DiffLine[] {
    const aLines = a.split('\n');
    const bLines = b.split('\n');
    const result: DiffLine[] = [];
    let i = 0;
    let j = 0;

    while (i < aLines.length || j < bLines.length) {
      if (i < aLines.length && j < bLines.length && aLines[i] === bLines[j]) {
        result.push({ type: 'same', localText: aLines[i], externalText: bLines[j] });
        i++;
        j++;
      } else {
        // Look ahead to find matching lines
        let matchFound = false;
        for (let lookahead = 1; lookahead <= 5 && !matchFound; lookahead++) {
          if (i + lookahead < aLines.length && aLines[i + lookahead] === bLines[j]) {
            // Lines removed from local
            for (let k = 0; k < lookahead; k++) {
              result.push({ type: 'remove', localText: aLines[i + k], externalText: '' });
            }
            i += lookahead;
            matchFound = true;
          } else if (j + lookahead < bLines.length && aLines[i] === bLines[j + lookahead]) {
            // Lines added in external
            for (let k = 0; k < lookahead; k++) {
              result.push({ type: 'add', localText: '', externalText: bLines[j + k] });
            }
            j += lookahead;
            matchFound = true;
          }
        }

        if (!matchFound) {
          if (j < bLines.length) {
            result.push({ type: 'add', localText: '', externalText: bLines[j] });
            j++;
          }
          if (i < aLines.length) {
            result.push({ type: 'remove', localText: aLines[i], externalText: '' });
            i++;
          }
        }
      }
    }
    return result;
  }

  let splitDiff = $derived(externalText != null ? computeSplitDiff(localText, externalText) : []);

  function handleKeepLocal() {
    keepLocal();
  }

  function handleAcceptExternal() {
    acceptExternal();
  }

  function handleDismiss() {
    dismissConflict();
  }
</script>

{#if conflict}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="overlay"
    onkeydown={(e) => {
      if (e.key === 'Escape') handleDismiss();
    }}
    role="dialog"
    aria-modal="true"
    aria-label={t('conflict.title')}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="dialog"
      style="background: var(--wb-editor-background); border: 1px solid var(--wb-border);"
    >
      <div class="dialog-header">
        <span class="icon"><Codicon name="alert-triangle" size={16} /></span>
        <h3>{t('conflict.title')}</h3>
      </div>
      <div class="dialog-body">
        <p>{t('conflict.description')}</p>
        <div class="conflict-details">
          <div class="detail">
            <span class="detail-label">{t('conflict.externalHash')}:</span>
            <code>{conflict.externalHash.slice(0, 8)}</code>
          </div>
          <div class="detail">
            <span class="detail-label">{t('conflict.lastModified')}</span>
            <span>{formatDateTime(new Date(conflict.externalMtime * 1000), getLocale())}</span>
          </div>
        </div>

        {#if isLoadingExternal}
          <div class="diff-loading">{t('common.loading')}</div>
        {:else if showDiff && splitDiff.length > 0}
          <div class="diff-toolbar">
            <button
              class="diff-view-btn"
              class:active={diffViewMode === 'split'}
              onclick={() => (diffViewMode = 'split')}>{t('conflict.splitView')}</button
            >
            <button
              class="diff-view-btn"
              class:active={diffViewMode === 'unified'}
              onclick={() => (diffViewMode = 'unified')}>{t('conflict.unifiedView')}</button
            >
          </div>

          {#if diffViewMode === 'split'}
            <!-- Side-by-side diff view -->
            <div class="diff-container split-view">
              <div class="diff-header-row">
                <span class="diff-label diff-label-local"
                  ><Codicon name="pencil" size={12} /> {t('conflict.local')}</span
                >
                <span class="diff-label diff-label-external"
                  ><Codicon name="download" size={12} /> {t('conflict.external')}</span
                >
              </div>
              <div class="diff-content split-content">
                {#each splitDiff as line}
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
            <!-- Unified diff view -->
            <div class="diff-container unified-view">
              <div class="diff-header-row">
                <span class="diff-label">{t('conflict.unifiedView')}</span>
              </div>
              <div class="diff-content">
                {#each splitDiff as line}
                  <div
                    class="diff-line"
                    class:diff-add={line.type === 'add'}
                    class:diff-remove={line.type === 'remove'}
                    class:diff-same={line.type === 'same'}
                  >
                    <span class="diff-marker">
                      {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                    </span>
                    <span class="diff-text"
                      >{line.type === 'add' ? line.externalText : line.localText}</span
                    >
                  </div>
                {/each}
              </div>
            </div>
          {/if}
        {/if}
      </div>
      <div class="dialog-actions">
        <button class="btn-secondary" onclick={handleDismiss}>
          {t('common.cancel')}
        </button>
        <button class="btn-secondary" onclick={handleAcceptExternal}>
          <Codicon name="download" size={14} />
          {t('conflict.keepExternal')}
        </button>
        <button class="btn-primary" onclick={handleKeepLocal}>
          <Codicon name="save" size={14} />
          {t('conflict.keepLocal')}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(0, 0, 0, 0.4);
  }

  .dialog {
    width: 520px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    border-radius: 12px;
    box-shadow: 0 8px 40px rgba(0, 0, 0, 0.25);
    padding: 24px;
    animation: slide-up-subtle 0.18s ease-out;
  }

  .dialog-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }

  .dialog-header .icon {
    font-size: 22px;
  }

  .dialog-header h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .dialog-body {
    margin-bottom: 20px;
  }

  .dialog-body p {
    font-size: 13px;
    color: var(--wb-sidebar-foreground);
    line-height: 1.5;
    margin-bottom: 12px;
  }

  .conflict-details {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
  }

  .detail {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .detail-label {
    color: var(--wb-sidebar-foreground);
    font-weight: 500;
  }

  .detail code {
    font-size: 11px;
    background: var(--wb-input-background);
    padding: 2px 6px;
    border-radius: 3px;
    font-family: var(--font-mono);
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .btn-primary,
  .btn-secondary {
    padding: 6px 14px;
    border-radius: 6px;
    font-size: 13px;
    cursor: pointer;
    border: none;
  }

  .btn-primary {
    background: var(--wb-accent);
    color: white;
  }

  .btn-secondary {
    background: transparent;
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
  }

  .diff-loading {
    text-align: center;
    padding: 16px;
    font-size: 12px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.6;
  }

  .diff-container {
    margin-top: 12px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    overflow: hidden;
  }

  .diff-header-row {
    display: flex;
    background: var(--wb-sidebar-background);
    border-bottom: 1px solid var(--wb-border);
    font-size: 11px;
    font-weight: 600;
  }

  .diff-label {
    flex: 1;
    padding: 6px 10px;
    text-align: center;
  }

  .diff-label-local {
    color: var(--wb-accent);
  }

  .diff-label-external {
    color: #d97706;
  }

  .diff-content {
    max-height: 200px;
    overflow-y: auto;
    font-family: var(--font-mono);
    font-size: 11px;
    background: var(--wb-editor-background);
  }

  .diff-line {
    padding: 1px 8px;
    display: flex;
    gap: 6px;
    white-space: pre;
  }

  .diff-line.diff-add {
    background: rgba(5, 150, 105, 0.12);
    color: #059669;
  }

  .diff-line.diff-remove {
    background: rgba(220, 38, 38, 0.1);
    color: #dc2626;
    text-decoration: line-through;
  }

  .diff-marker {
    width: 12px;
    flex-shrink: 0;
    text-align: center;
    font-weight: 700;
  }

  /* 鈹€鈹€ P2-6 enhanced diff styles 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€ */
  .diff-toolbar {
    display: flex;
    gap: 4px;
    margin-top: 12px;
    margin-bottom: 8px;
  }

  .diff-view-btn {
    padding: 2px 10px;
    border: 1px solid var(--wb-border);
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 11px;
    cursor: pointer;
    border-radius: 3px;
  }

  .diff-view-btn.active {
    background: var(--wb-accent);
    color: white;
    border-color: var(--wb-accent);
  }

  .split-view .split-content {
    max-height: 240px;
    overflow-y: auto;
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .split-view .diff-row {
    display: flex;
    border-bottom: 1px solid color-mix(in srgb, var(--wb-border) 50%, transparent);
  }

  .split-view .diff-cell {
    flex: 1;
    padding: 1px 6px;
    white-space: pre;
    overflow: hidden;
    text-overflow: ellipsis;
    display: flex;
    gap: 4px;
    min-width: 0;
  }

  .split-view .diff-cell:first-child {
    border-right: 1px solid var(--wb-border);
  }

  .split-view .diff-cell.diff-add {
    background: rgba(5, 150, 105, 0.08);
  }

  .split-view .diff-cell.diff-remove {
    background: rgba(220, 38, 38, 0.08);
  }

  .split-view .diff-cell.diff-same {
    background: transparent;
  }

  .split-view .diff-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .split-view .diff-marker {
    width: 12px;
    flex-shrink: 0;
    text-align: center;
    font-weight: 700;
    opacity: 0.5;
  }
</style>
