<script lang="ts">
  /**
   * Modal — unified overlay component.
   *
   * Replaces ~6 duplicate overlay implementations across the codebase.
   * Features: backdrop click to close, Escape key, focus trap, animation.
   */

  import { onMount } from 'svelte';
  import { t } from '@nexus-note/i18n';
  import Codicon from './Codicon.svelte';

  interface Props {
    onClose: () => void;
    title?: string;
    /** Modal width (default: 520px). */
    width?: string;
    /** Whether to show the close button (default: true). */
    showClose?: boolean;
    children?: import('svelte').Snippet;
  }

  let { onClose, title = '', width = '520px', showClose = true, children }: Props = $props();

  let modalEl: HTMLDivElement | undefined = $state();

  function handleBackdrop(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      onClose();
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
    // Basic focus trap: Tab cycles within modal
    if (e.key === 'Tab' && modalEl) {
      const focusable = modalEl.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  onMount(() => {
    // Focus the first focusable element inside the modal
    if (modalEl) {
      const first = modalEl.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      first?.focus();
    }
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="modal-backdrop animate-slide-up-subtle"
  onclick={handleBackdrop}
  onkeydown={handleKeydown}
  role="dialog"
  aria-modal="true"
  aria-label={title || undefined}
>
  <div class="modal-content" bind:this={modalEl} style="max-width: {width};">
    {#if title || showClose}
      <div class="modal-header">
        {#if title}
          <h3 class="modal-title">{title}</h3>
        {/if}
        {#if showClose}
          <button class="modal-close" onclick={onClose} aria-label={t('modal.close')}>
            <Codicon name="close" size={18} />
          </button>
        {/if}
      </div>
    {/if}
    <div class="modal-body">
      {@render children?.()}
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(2px);
  }

  .modal-content {
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
    border-radius: 10px;
    box-shadow: 0 8px 40px rgba(0, 0, 0, 0.18);
    width: calc(100vw - 48px);
    max-height: 85vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px 12px;
    border-bottom: 1px solid var(--wb-border);
    flex-shrink: 0;
  }

  .modal-title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
    color: var(--wb-editor-foreground);
  }

  .modal-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    cursor: pointer;
    border-radius: 4px;
    opacity: 0.7;
    transition:
      opacity 0.15s,
      background 0.15s;
    padding: 0;
  }
  .modal-close:hover {
    opacity: 1;
    background: var(--wb-border);
  }

  .modal-body {
    flex: 1;
    overflow-y: auto;
    padding: 20px;
  }
</style>
