<script lang="ts">
  import Codicon from './Codicon.svelte';
  import type { CodiconName } from './codicon-map';

  interface Props {
    name: CodiconName;
    label: string;
    size?: number;
    active?: boolean;
    disabled?: boolean;
    onclick?: (e: MouseEvent) => void;
    onpointerdown?: (e: PointerEvent) => void;
  }

  let {
    name,
    label,
    size = 16,
    active = false,
    disabled = false,
    onclick,
    onpointerdown,
  }: Props = $props();
</script>

<button
  type="button"
  class="icon-btn"
  class:active
  {disabled}
  aria-label={label}
  title={label}
  {onclick}
  {onpointerdown}
>
  <Codicon {name} {size} />
</button>

<style>
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm, 4px);
    background: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0.7;
    transition:
      opacity 0.12s,
      background 0.12s;
    -webkit-app-region: no-drag;
    app-region: no-drag;
    pointer-events: auto;
    position: relative;
    z-index: 1;
  }

  .icon-btn:hover:not(:disabled) {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }

  .icon-btn.active {
    opacity: 1;
  }

  .icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
</style>
