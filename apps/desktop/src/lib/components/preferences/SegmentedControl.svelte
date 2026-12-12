<script lang="ts">
  interface Option {
    id: string;
    label: string;
  }

  interface Props {
    options: Option[];
    value: string;
    onchange: (id: string) => void;
  }

  let { options, value, onchange }: Props = $props();
</script>

<div class="segmented" role="group">
  {#each options as opt (opt.id)}
    <button
      type="button"
      class="segment"
      class:active={value === opt.id}
      aria-pressed={value === opt.id}
      onclick={() => onchange(opt.id)}
    >
      {opt.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--wb-border) 35%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-border) 70%, transparent);
  }

  .segment {
    padding: 5px 12px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background 0.12s,
      color 0.12s,
      box-shadow 0.12s;
    white-space: nowrap;
  }

  .segment:hover:not(.active) {
    background: color-mix(in srgb, var(--wb-list-hover-background) 80%, transparent);
    color: var(--wb-editor-foreground);
  }

  .segment.active {
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
    font-weight: 600;
  }
</style>
