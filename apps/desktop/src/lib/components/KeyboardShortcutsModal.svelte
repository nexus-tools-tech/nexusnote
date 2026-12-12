<script lang="ts">
  /**
   * KeyboardShortcutsModal — reference modal showing all registered keyboard shortcuts.
   *
   * Lists all commands with their shortcuts from the command registry.
   * Grouped by category for easy browsing.
   */

  import { t } from '@nexus-note/i18n';
  import {
    getShortcutsSearch,
    setShortcutsSearch,
    clearShortcutsSearch,
  } from '../stores/modal-ui.svelte';
  import Modal from '../ui/Modal.svelte';
  import Codicon from '../ui/Codicon.svelte';
  import { getCommandsByCategory } from '../commands/registry';
  import type { CommandDef } from '../commands/types';
  import { getAllKeybindings } from '../commands/keybindings';

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  // Build shortcut lookup map
  const shortcutMap = $derived(() => {
    const map = new Map<string, string>();
    for (const kb of getAllKeybindings()) {
      if (kb.shortcut) {
        map.set(kb.command.id, kb.shortcut);
      }
    }
    return map;
  });

  const categories: Array<{ labelKey: string; id: string; commands: CommandDef[] }> = [
    { labelKey: 'menu.file', id: 'file', commands: getCommandsByCategory('file') },
    { labelKey: 'menu.edit', id: 'edit', commands: getCommandsByCategory('edit') },
    { labelKey: 'menu.view', id: 'view', commands: getCommandsByCategory('view') },
    {
      labelKey: 'menu.appearance',
      id: 'appearance',
      commands: getCommandsByCategory('appearance'),
    },
    { labelKey: 'menu.help', id: 'help', commands: getCommandsByCategory('help') },
  ];

  // Search text lives in modal-ui.svelte (module scope) so the I18nBridge
  // {#key} remount on language switch doesn't clear it.
  const searchQuery = $derived(getShortcutsSearch());

  const filteredCategories = $derived(() => {
    if (!searchQuery) return categories;
    const q = searchQuery.toLowerCase();
    return categories
      .map((cat) => ({
        ...cat,
        commands: cat.commands.filter(
          (cmd) =>
            t(cmd.i18nKey).toLowerCase().includes(q) ||
            (cmd.shortcut ?? '').toLowerCase().includes(q),
        ),
      }))
      .filter((cat) => cat.commands.length > 0);
  });

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      close();
    }
  }

  // Fresh filter on every open; the module store only exists to survive
  // the I18nBridge remount mid-session.
  function close(): void {
    clearShortcutsSearch();
    onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<Modal onClose={close} title={t('help.keyboardShortcuts')} width="560px">
  <div class="shortcuts-modal">
    <!-- Search -->
    <div class="search-bar">
      <Codicon name="search" size={14} />
      <input
        type="text"
        class="search-input"
        placeholder={t('commandPalette.placeholder')}
        value={searchQuery}
        oninput={(e) => setShortcutsSearch((e.target as HTMLInputElement).value)}
        aria-label={t('commandPalette.placeholder')}
      />
    </div>

    <!-- Shortcuts list -->
    <div class="shortcuts-list">
      {#each filteredCategories() as category}
        <div class="shortcut-group">
          <div class="group-header">{t(category.labelKey)}</div>
          {#each category.commands as cmd}
            {@const shortcut = shortcutMap().get(cmd.id)}
            <div class="shortcut-row">
              <span class="shortcut-label">{t(cmd.i18nKey)}</span>
              <span class="shortcut-keys">
                {#if shortcut}
                  <kbd class="shortcut-key">{shortcut}</kbd>
                {/if}
              </span>
            </div>
          {/each}
        </div>
      {/each}

      {#if filteredCategories().length === 0}
        <div class="no-results">{t('commandPalette.noResults')}</div>
      {/if}
    </div>
  </div>
</Modal>

<style>
  .shortcuts-modal {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: 70vh;
  }

  .search-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    background: var(--wb-input-background, var(--wb-editor-background));
    border: 1px solid var(--wb-input-border, var(--wb-border));
    border-radius: 6px;
    opacity: 0.8;
  }

  .search-bar:focus-within {
    opacity: 1;
    border-color: var(--wb-accent, var(--wb-accent));
  }

  .search-input {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--wb-input-foreground, var(--wb-editor-foreground));
    font-size: 13px;
    font-family: inherit;
    outline: none;
  }

  .shortcuts-list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .shortcut-group {
    border-radius: 6px;
  }

  .group-header {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    opacity: 0.5;
    padding: 4px 0;
    margin-bottom: 2px;
  }

  .shortcut-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 8px;
    border-radius: 4px;
    transition: background 0.1s;
  }

  .shortcut-row:hover {
    background: var(--wb-list-hover-background, var(--wb-border));
  }

  .shortcut-label {
    font-size: 13px;
    color: var(--wb-editor-foreground, var(--wb-editor-foreground));
  }

  .shortcut-keys {
    display: flex;
    gap: 4px;
    align-items: center;
  }

  .shortcut-key {
    display: inline-block;
    padding: 2px 8px;
    font-size: 11px;
    font-family: var(--font-mono);
    background: var(--wb-list-hover-background, var(--wb-border));
    border: 1px solid var(--wb-border, var(--wb-border));
    border-radius: 4px;
    color: var(--wb-sidebar-foreground, var(--wb-sidebar-foreground));
    white-space: nowrap;
  }

  .no-results {
    text-align: center;
    padding: 24px;
    opacity: 0.5;
    font-size: 13px;
  }
</style>
