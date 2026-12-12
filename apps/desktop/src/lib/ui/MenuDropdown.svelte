<script lang="ts">
  /**
   * MenuDropdown — VS Code-style dropdown submenu panel.
   */

  import type { MenuEntry } from '../commands/types';
  import { isMenuSeparator } from '../commands/types';
  import Codicon from './Codicon.svelte';
  import type { CodiconName } from './codicon-map';
  import { t } from '@nexus-note/i18n';

  interface Props {
    items: MenuEntry[];
    onSelect: (id: string) => void;
    onClose: () => void;
    onMouseEnter?: () => void;
  }

  let { items, onSelect, onClose, onMouseEnter }: Props = $props();

  function getCommandIcon(icon: string | undefined): CodiconName | null {
    return icon ?? null;
  }

  function isEnabled(entry: MenuEntry): boolean {
    if (isMenuSeparator(entry)) return true;
    return entry.enabled ? entry.enabled() : true;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="menu-dropdown animate-slide-up-subtle"
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
  onmouseenter={onMouseEnter}
  role="menu"
>
  {#each items as entry}
    {#if isMenuSeparator(entry)}
      <div class="menu-divider"></div>
    {:else}
      {@const disabled = !isEnabled(entry)}
      <button
        class="menu-item"
        class:disabled
        onclick={() => !disabled && onSelect(entry.id)}
        role="menuitem"
        aria-disabled={disabled}
        {disabled}
      >
        <span class="menu-item-icon">
          {#if getCommandIcon(entry.icon)}
            <Codicon name={getCommandIcon(entry.icon)!} size={14} />
          {:else}
            <span class="menu-item-icon-placeholder"></span>
          {/if}
        </span>
        <span class="menu-item-label">{t(entry.i18nKey)}</span>
        <span class="menu-item-spacer"></span>
        {#if entry.checked?.()}
          <span class="menu-item-check"><Codicon name="check" size={12} /></span>
        {:else if entry.shortcut}
          <span class="menu-item-shortcut">{entry.shortcut}</span>
        {/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .menu-dropdown {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 60;
    border-radius: 6px;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.14);
    padding: 4px;
    min-width: 220px;
    max-width: 360px;
    opacity: 1;
    background: var(--wb-menu-background, var(--color-bg));
    border: 1px solid var(--wb-border, var(--color-border));
  }

  .menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 5px 10px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    border-radius: 4px;
    gap: 8px;
    transition: background 0.1s;
  }

  .menu-item:hover:not(.disabled) {
    background: var(--wb-list-hover-background);
  }

  .menu-item.disabled {
    opacity: 0.45;
    cursor: default;
  }

  .menu-item-icon {
    width: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.6;
  }

  .menu-item-icon-placeholder {
    width: 14px;
    display: inline-block;
  }

  .menu-item-label {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .menu-item-spacer {
    flex: 1;
    min-width: 16px;
  }

  .menu-item-shortcut {
    font-size: 11px;
    opacity: 0.5;
    font-family: var(--font-mono);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .menu-item-check {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    color: var(--wb-accent);
    flex-shrink: 0;
  }

  .menu-divider {
    height: 1px;
    background: var(--wb-border);
    margin: 4px 8px;
  }
</style>
