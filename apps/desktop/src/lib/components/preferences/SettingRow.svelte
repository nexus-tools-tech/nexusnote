<script lang="ts">
  interface Props {
    label: string;
    hint?: string;
    disabled?: boolean;
    stacked?: boolean;
    children?: import('svelte').Snippet;
  }

  let { label, hint = '', disabled = false, stacked = false, children }: Props = $props();
</script>

<div class="setting-row" class:disabled class:stacked>
  <div class="setting-label">
    <span class="label-text">{label}</span>
    {#if hint}
      <span class="label-hint">{hint}</span>
    {/if}
  </div>
  <div class="setting-control">
    {@render children?.()}
  </div>
</div>

<style>
  .setting-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 16px 24px;
    align-items: center;
    padding: 14px 0;
    border-bottom: 1px solid color-mix(in srgb, var(--wb-border) 55%, transparent);
  }

  .setting-row:last-child {
    border-bottom: none;
  }

  .setting-row.stacked {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .setting-row.stacked .setting-control {
    justify-content: stretch;
  }

  .setting-row.disabled {
    opacity: 0.45;
    pointer-events: none;
  }

  .setting-label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .label-text {
    font-size: 13px;
    font-weight: 500;
    color: var(--wb-editor-foreground);
    line-height: 1.35;
  }

  .label-hint {
    font-size: 12px;
    line-height: 1.45;
    color: var(--wb-sidebar-foreground);
    opacity: 0.72;
  }

  .setting-control {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-shrink: 0;
  }
</style>
