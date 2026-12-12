<script lang="ts">
  interface Props {
    checked: boolean;
    onchange: (checked: boolean) => void;
    disabled?: boolean;
    ariaLabel?: string;
  }

  let { checked, onchange, disabled = false, ariaLabel = '' }: Props = $props();
</script>

<button
  type="button"
  class="toggle"
  class:on={checked}
  {disabled}
  aria-label={ariaLabel || undefined}
  aria-pressed={checked}
  onclick={() => onchange(!checked)}
>
  <span class="toggle-thumb"></span>
</button>

<style>
  .toggle {
    position: relative;
    width: 40px;
    height: 22px;
    border: none;
    border-radius: 11px;
    background: color-mix(in srgb, var(--wb-border) 80%, var(--wb-sidebar-foreground));
    cursor: pointer;
    padding: 0;
    transition: background 0.18s ease;
    flex-shrink: 0;
  }

  .toggle:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .toggle.on {
    background: var(--wb-accent);
  }

  .toggle-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
    transition: transform 0.18s ease;
  }

  .toggle.on .toggle-thumb {
    transform: translateX(18px);
  }
</style>
