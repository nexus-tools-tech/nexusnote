<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '@nexus-note/i18n';
  import {
    closeInlinePrompt,
    getInlinePending,
    getInlinePrompt,
  } from '../../stores/inline-ai.svelte';
  import { submitInlinePrompt } from '../../ai/inline-completion';

  const prompt = $derived(getInlinePrompt());
  const pending = $derived(getInlinePending());

  let inputEl: HTMLTextAreaElement | undefined = $state();
  let value = $state('');
  let posX = $state(0);
  let posY = $state(0);

  const MAX_INPUT_H = 132;

  function clamp() {
    const margin = 8;
    const width = 360;
    // Measure the real box (it grows with multi-line input) instead of a
    // fixed height, and flip above the cursor when there is no room below
    // so the box never covers the line being edited.
    const box = document.querySelector('.inline-ai-prompt') as HTMLElement | null;
    const height = box?.offsetHeight ?? 96;
    let x = prompt?.x ?? 0;
    let y = prompt?.y ?? 0;
    if (x + width > window.innerWidth - margin) x = window.innerWidth - width - margin;
    if (y + height > window.innerHeight - margin) {
      const above = (prompt?.anchorTop ?? y) - height - 8;
      y = above >= margin ? above : Math.max(margin, window.innerHeight - height - margin);
    }
    posX = Math.max(margin, x);
    posY = Math.max(margin, y);
  }

  function autosize() {
    const el = inputEl;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_H)}px`;
    clamp();
  }

  $effect(() => {
    void prompt?.x;
    void prompt?.y;
    value = '';
    requestAnimationFrame(() => {
      autosize();
      inputEl?.focus();
    });
  });

  // Grow with newlines (single line stays vertically centered via CSS).
  $effect(() => {
    void value;
    autosize();
  });

  async function submit() {
    if (pending) return;
    await submitInlinePrompt(value);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeInlinePrompt();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      void submit();
    }
  }

  onMount(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      const box = document.querySelector('.inline-ai-prompt');
      if (box && target && box.contains(target)) return;
      closeInlinePrompt();
    };
    window.addEventListener('pointerdown', onPointer, true);
    return () => window.removeEventListener('pointerdown', onPointer, true);
  });
</script>

{#if prompt}
  <div
    class="inline-ai-prompt"
    style="left: {posX}px; top: {posY}px;"
    role="dialog"
    aria-label={t(prompt.kind === 'rewrite' ? 'ai.inline.rewriteTitle' : 'ai.inline.prompt')}
  >
    <textarea
      bind:this={inputEl}
      bind:value
      rows="1"
      disabled={pending}
      placeholder={t(
        prompt.kind === 'rewrite' ? 'ai.inline.rewritePlaceholder' : 'ai.inline.promptPlaceholder',
      )}
      onkeydown={onKeydown}
    ></textarea>
    <div class="prompt-row">
      <span class="hint">{t('ai.inline.escHint')}</span>
      <button type="button" class="primary" disabled={pending} onclick={() => void submit()}>
        {pending ? t('ai.inline.pending') : t('ai.inline.generate')}
      </button>
    </div>
  </div>
{/if}

<style>
  .inline-ai-prompt {
    position: fixed;
    z-index: 400;
    width: 360px;
    padding: 8px;
    border-radius: 6px;
    background: var(--wb-menu-background, var(--color-bg));
    border: 1px solid var(--wb-border, var(--md-border));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  textarea {
    width: 100%;
    resize: none;
    border: 1px solid var(--wb-border, var(--md-border));
    border-radius: 4px;
    background: var(--wb-input-background, transparent);
    color: var(--wb-editor-foreground, var(--color-fg));
    font: inherit;
    font-size: 13px;
    line-height: 1.5;
    padding: 7px 8px;
    max-height: 132px;
    overflow-y: auto;
    outline: none;
  }

  textarea:focus {
    border-color: var(--wb-accent, #007acc);
  }

  .prompt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .hint {
    font-size: 11px;
    opacity: 0.55;
  }

  .primary {
    border: none;
    border-radius: 4px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
    background: var(--wb-accent, #007acc);
    color: #fff;
  }

  .primary:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
