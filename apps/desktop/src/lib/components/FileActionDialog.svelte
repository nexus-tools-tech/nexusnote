<script lang="ts">
  /**
   * FileActionDialog — modal dialog for File Tree operations (Rename, Delete, New File, New Folder).
   */

  import { onMount } from 'svelte';
  import Modal from '../ui/Modal.svelte';
  import { t } from '@nexus-note/i18n';

  export type FileActionMode = 'rename' | 'new-file' | 'new-folder' | 'delete';

  interface Props {
    mode: FileActionMode;
    targetName: string;
    targetPath: string;
    isDir: boolean;
    onClose: () => void;
    onConfirm: (newName?: string) => Promise<void> | void;
  }

  let { mode, targetName, isDir, onClose, onConfirm }: Props = $props();

  let inputValue = $state('');
  let inputEl: HTMLInputElement | undefined = $state();
  let isSubmitting = $state(false);
  let errorMessage = $state('');

  const title = $derived.by(() => {
    switch (mode) {
      case 'rename':
        return t('fileContextMenu.renameTitle');
      case 'new-file':
        return t('fileContextMenu.newFileTitle');
      case 'new-folder':
        return t('fileContextMenu.newFolderTitle');
      case 'delete':
        return t('fileContextMenu.deleteConfirmTitle');
    }
  });

  onMount(() => {
    if (mode === 'rename') {
      inputValue = targetName;
      requestAnimationFrame(() => {
        if (!inputEl) return;
        inputEl.focus();
        if (!isDir && targetName.includes('.')) {
          const dotIdx = targetName.lastIndexOf('.');
          inputEl.setSelectionRange(0, dotIdx);
        } else {
          inputEl.select();
        }
      });
    } else if (mode === 'new-file') {
      inputValue = 'untitled.md';
      requestAnimationFrame(() => {
        if (!inputEl) return;
        inputEl.focus();
        inputEl.setSelectionRange(0, 'untitled'.length);
      });
    } else if (mode === 'new-folder') {
      inputValue = 'new-folder';
      requestAnimationFrame(() => {
        if (!inputEl) return;
        inputEl.focus();
        inputEl.select();
      });
    }
  });

  async function handleSubmit() {
    if (isSubmitting) return;
    errorMessage = '';

    if (mode === 'delete') {
      isSubmitting = true;
      try {
        await onConfirm();
        onClose();
      } catch (e) {
        errorMessage = e instanceof Error ? e.message : String(e);
      } finally {
        isSubmitting = false;
      }
      return;
    }

    const trimmed = inputValue.trim();
    if (!trimmed) {
      errorMessage = t('fileContextMenu.namePlaceholder');
      return;
    }

    if (mode === 'rename' && trimmed === targetName) {
      onClose();
      return;
    }

    isSubmitting = true;
    try {
      await onConfirm(trimmed);
      onClose();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : String(e);
    } finally {
      isSubmitting = false;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleSubmit();
    }
  }
</script>

<Modal {onClose} {title} width="440px">
  <div class="action-dialog">
    {#if mode === 'delete'}
      <div class="delete-warning">
        <p class="warning-text">
          {isDir
            ? t('fileContextMenu.deleteFolderConfirmMessage', { name: targetName })
            : t('fileContextMenu.deleteConfirmMessage', { name: targetName })}
        </p>
      </div>
    {:else}
      <div class="input-group">
        <input
          bind:this={inputEl}
          type="text"
          class="text-input"
          placeholder={t('fileContextMenu.namePlaceholder')}
          bind:value={inputValue}
          onkeydown={handleKeydown}
          disabled={isSubmitting}
        />
      </div>
    {/if}

    {#if errorMessage}
      <div class="error-banner animate-slide-up-subtle">
        {errorMessage}
      </div>
    {/if}

    <div class="dialog-actions">
      <button
        type="button"
        class="btn-secondary"
        onclick={onClose}
        disabled={isSubmitting}
      >
        {t('common.cancel')}
      </button>

      {#if mode === 'delete'}
        <button
          type="button"
          class="btn-danger"
          onclick={handleSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? t('common.deleting') : t('fileContextMenu.delete')}
        </button>
      {:else}
        <button
          type="button"
          class="btn-primary"
          onclick={handleSubmit}
          disabled={isSubmitting || !inputValue.trim()}
        >
          {isSubmitting ? t('common.saving') : t('common.confirm')}
        </button>
      {/if}
    </div>
  </div>
</Modal>

<style>
  .action-dialog {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .delete-warning {
    padding: 6px 0;
  }

  .warning-text {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--wb-editor-foreground);
    opacity: 0.9;
  }

  .input-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .text-input {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid var(--wb-border);
    background: var(--wb-menu-background, var(--wb-editor-background));
    color: var(--wb-editor-foreground);
    font-size: 13.5px;
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .text-input:focus {
    border-color: var(--wb-focus-border, #007acc);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--wb-focus-border, #007acc) 25%, transparent);
  }

  .error-banner {
    padding: 8px 12px;
    background: color-mix(in srgb, #ef4444 12%, transparent);
    border: 1px solid color-mix(in srgb, #ef4444 35%, transparent);
    color: #ef4444;
    border-radius: 6px;
    font-size: 12.5px;
    line-height: 1.4;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }

  .btn-secondary,
  .btn-primary,
  .btn-danger {
    padding: 7px 16px;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    border: none;
    transition: all 0.12s ease;
  }

  .btn-secondary {
    background: var(--wb-list-hover-background, rgba(0, 0, 0, 0.06));
    color: var(--wb-editor-foreground);
  }

  .btn-secondary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wb-editor-foreground) 12%, transparent);
  }

  .btn-primary {
    background: var(--wb-button-background, #007acc);
    color: var(--wb-button-foreground, #fff);
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--wb-button-hover-background, #0062a3);
  }

  .btn-danger {
    background: #ef4444;
    color: #fff;
  }

  .btn-danger:hover:not(:disabled) {
    background: #dc2626;
  }

  .btn-secondary:disabled,
  .btn-primary:disabled,
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
