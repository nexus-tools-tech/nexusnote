<script lang="ts">
  /**
   * MenuBar — VS Code-style application menu bar.
   *
   * Consumes commands from the registry and renders them as dropdown menus.
   * Supports hover-to-switch when a menu is already open.
   */

  import { getMenuItemsForCategory } from '../commands/registry';
  import { executeCommand } from '../commands/execute';
  import type { MenuEntry } from '../commands/types';
  import { getActiveTabId, getActiveTab } from '../stores/doc-model.svelte';
  import { getSidebarVisible } from '../stores/ui.svelte';
  import { getSettings } from '../stores/settings.svelte';
  import { getColorScheme, getDocumentAccent } from '../stores/theme.svelte';
  import { getAiPanelOpen } from '../stores/ai-panel.svelte';
  import MenuDropdown from './MenuDropdown.svelte';
  import { t } from '@nexus-note/i18n';

  interface MenuGroup {
    labelKey: string;
    category: string;
    items: MenuEntry[];
  }

  // Touch reactive stores so menu items re-resolve when context changes.
  const menuContext = $derived([
    getActiveTabId(),
    getActiveTab()?.editable,
    getActiveTab()?.kind,
    getSettings().showLineNumbers,
    getSettings().wordWrap,
    getSettings().typewriterMode,
    getSettings().focusMode,
    getSettings().autoSave,
    getSidebarVisible(),
    getAiPanelOpen(),
    getColorScheme(),
    getDocumentAccent(),
  ]);

  const menuGroups = $derived.by((): MenuGroup[] => {
    void menuContext;
    return [
      { labelKey: 'menu.file', category: 'file', items: getMenuItemsForCategory('file') },
      { labelKey: 'menu.edit', category: 'edit', items: getMenuItemsForCategory('edit') },
      { labelKey: 'menu.view', category: 'view', items: getMenuItemsForCategory('view') },
      {
        labelKey: 'menu.appearance',
        category: 'appearance',
        items: getMenuItemsForCategory('appearance'),
      },
      { labelKey: 'menu.help', category: 'help', items: getMenuItemsForCategory('help') },
    ];
  });

  let activeDropdown = $state<string | null>(null);
  let hoverTimeout: ReturnType<typeof setTimeout> | undefined;

  function openMenu(category: string) {
    if (hoverTimeout) clearTimeout(hoverTimeout);
    activeDropdown = category;
  }

  function toggleDropdown(category: string) {
    activeDropdown = activeDropdown === category ? null : category;
  }

  function handleMouseEnter(category: string) {
    // Only auto-switch when a menu is already open
    if (activeDropdown !== null) {
      if (hoverTimeout) clearTimeout(hoverTimeout);
      hoverTimeout = setTimeout(() => openMenu(category), 50);
    }
  }

  function handleMenuLeave() {
    // When mouse leaves the entire menubar, give user time to enter dropdown
    if (hoverTimeout) clearTimeout(hoverTimeout);
    hoverTimeout = setTimeout(() => {
      if (activeDropdown !== null) activeDropdown = null;
    }, 200);
  }

  function cancelClose() {
    if (hoverTimeout) clearTimeout(hoverTimeout);
  }

  function handleCommand(id: string) {
    executeCommand(id);
    activeDropdown = null;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="menubar"
  style="background: var(--wb-titlebar-background); color: var(--wb-titlebar-foreground);"
  onmouseleave={handleMenuLeave}
>
  {#each menuGroups as group}
    <div class="menu-group">
      <button
        class="menubar-item"
        class:active={activeDropdown === group.category}
        onclick={() => toggleDropdown(group.category)}
        onmouseenter={() => handleMouseEnter(group.category)}
        aria-haspopup="menu"
        aria-expanded={activeDropdown === group.category}
      >
        {t(group.labelKey)}
      </button>

      {#if activeDropdown === group.category}
        <MenuDropdown
          items={group.items}
          onSelect={handleCommand}
          onClose={() => (activeDropdown = null)}
          onMouseEnter={cancelClose}
        />
      {/if}
    </div>
  {/each}
</div>

<style>
  .menubar {
    display: flex;
    align-items: center;
    height: 32px;
    flex-shrink: 0;
    user-select: none;
    -webkit-app-region: no-drag;
    app-region: no-drag;
    pointer-events: auto;
    position: relative;
    z-index: 2;
  }

  .menu-group {
    position: relative;
  }

  .menubar-item {
    padding: 2px 10px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 13px;
    cursor: pointer;
    border-radius: 4px;
    opacity: 0.85;
    transition:
      opacity 0.15s,
      background 0.15s;
    height: 26px;
    white-space: nowrap;
    -webkit-app-region: no-drag;
    app-region: no-drag;
    pointer-events: auto;
    touch-action: manipulation;
  }

  .menubar-item:hover,
  .menubar-item.active {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }
</style>
