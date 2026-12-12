<script lang="ts">
  /**
   * Button — unified button primitive consuming workbench tokens.
   *
   * Supports variants: default, primary, icon.
   * All styles reference --wb-* CSS variables for theming.
   */

  interface Props {
    variant?: 'default' | 'primary' | 'icon';
    size?: 'sm' | 'md';
    disabled?: boolean;
    title?: string;
    ariaLabel?: string;
    onclick?: (e: MouseEvent) => void;
    children?: import('svelte').Snippet;
  }

  let {
    variant = 'default',
    size = 'md',
    disabled = false,
    title = '',
    ariaLabel = '',
    onclick,
    children,
  }: Props = $props();
</script>

<button
  class="btn btn-{variant} btn-{size}"
  {disabled}
  {title}
  aria-label={ariaLabel || title || undefined}
  {onclick}
>
  {#if children}
    {@render children()}
  {/if}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    border: none;
    border-radius: 3px;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
    transition:
      opacity 0.15s,
      background 0.15s;
    white-space: nowrap;
    user-select: none;
  }

  .btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .btn-sm {
    padding: 1px 6px;
    font-size: 12px;
    height: 22px;
  }

  .btn-md {
    padding: 2px 8px;
    font-size: 13px;
    height: 26px;
  }

  .btn-default {
    background: var(--wb-button-background, transparent);
    color: var(--wb-button-foreground, inherit);
    opacity: 0.85;
  }

  .btn-default:hover:not(:disabled) {
    opacity: 1;
    background: var(--wb-button-hover, rgba(255, 255, 255, 0.1));
  }

  .btn-primary {
    background: var(--wb-accent, #4f46e5);
    color: var(--wb-button-primary-foreground, #ffffff);
    opacity: 1;
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--wb-accent-hover, #4338ca);
  }

  .btn-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    background: transparent;
    color: inherit;
    opacity: 0.6;
  }

  .btn-icon:hover:not(:disabled) {
    opacity: 1;
    background: var(--wb-button-hover, rgba(255, 255, 255, 0.1));
  }
</style>
