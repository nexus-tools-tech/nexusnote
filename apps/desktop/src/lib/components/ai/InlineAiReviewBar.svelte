<script lang="ts">
  import { t } from '@nexus-note/i18n';
  import { getEditorHandle } from '../../stores/editor-view.svelte';
  import { getInlinePending, getInlineReviewOpen } from '../../stores/inline-ai.svelte';
  import {
    acceptInlineRewrite,
    rejectInlineRewrite,
    getPendingInlineRewrite,
  } from '../../ai/inline-completion';

  const reviewOpen = $derived(getInlineReviewOpen());
  const pending = $derived(getInlinePending());

  let layout = $state<{ x: number; y: number; pending: boolean } | null>(null);

  $effect(() => {
    if (!reviewOpen) {
      layout = null;
      return;
    }
    let raf = 0;
    const tick = () => {
      const handle = getEditorHandle();
      const diff = getPendingInlineRewrite();
      if (!handle || !diff) {
        layout = { x: 24, y: 24, pending: true };
      } else {
        // Anchor below the live caret (falls back to editor bottom-left):
        // the spinner + actions sit where the eyes already are.
        const margin = 8;
        const barH = 40;
        let coords: { x: number; top: number; bottom: number } | null = null;
        try {
          coords = handle.getCaretCoords();
        } catch {
          coords = null;
        }
        if (coords && Number.isFinite(coords.x) && Number.isFinite(coords.bottom)) {
          let y = coords.bottom + 8;
          if (y + barH > window.innerHeight - margin) {
            y = Math.max(margin, coords.top - barH - 8);
          }
          layout = {
            x: Math.max(margin, Math.min(coords.x, window.innerWidth - 220)),
            y,
            pending: diff.pending,
          };
        } else {
          const rect = handle.getRoot().getBoundingClientRect();
          layout = {
            x: rect.left + 32,
            y: rect.bottom - 48,
            pending: diff.pending,
          };
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });
</script>

{#if reviewOpen && layout}
  <div class="inline-ai-review" style="left: {layout.x}px; top: {layout.y}px;" role="status">
    {#if layout.pending || pending}
      <span class="spinner" aria-hidden="true"></span>
    {/if}
    <span class="label">
      {layout.pending || pending ? t('ai.inline.pending') : t('ai.inline.reviewHint')}
    </span>
    <button type="button" class="ghost" onclick={() => rejectInlineRewrite()}>{t('ai.inline.reject')}</button>
    <button
      type="button"
      class="primary"
      disabled={layout.pending || pending}
      onclick={() => acceptInlineRewrite()}
    >
      {t('ai.inline.accept')}
    </button>
  </div>
{/if}

<style>
  .inline-ai-review {
    position: fixed;
    z-index: 390;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--wb-menu-background, var(--color-bg));
    border: 1px solid var(--wb-border, var(--md-border));
    font-size: 12px;
  }

  .label {
    opacity: 0.7;
    margin-right: 4px;
  }

  .spinner {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--wb-accent, #007acc) 25%, transparent);
    border-top-color: var(--wb-accent, #007acc);
    animation: inline-review-spin 0.8s linear infinite;
  }

  @keyframes inline-review-spin {
    to {
      transform: rotate(360deg);
    }
  }

  button {
    border: none;
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
  }

  .ghost {
    background: transparent;
    color: var(--wb-editor-foreground, var(--color-fg));
  }

  .primary {
    background: var(--wb-accent, #007acc);
    color: #fff;
  }

  .primary:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
