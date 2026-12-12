<script lang="ts">
  /**
   * Command Palette � unified command search and execution.
   */
  import { onMount } from 'svelte';
  import { ALL_COMMANDS } from '../commands/registry';
  import type { CommandDef } from '../commands/types';
  import { t } from '@nexus-note/i18n';
  import {
    getPaletteSearch,
    setPaletteSearch,
    clearPaletteSearch,
  } from '../stores/modal-ui.svelte';
  import { getLogger, errorFields } from '@nexus-note/logger';
  import Codicon from '../ui/Codicon.svelte';
  import type { CodiconName } from '../ui/codicon-map';

  const log = getLogger('CommandPalette');

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  // Search text lives in modal-ui.svelte (module scope) so the I18nBridge
  // {#key} remount on language switch doesn't clear it. activeIndex stays
  // local — resetting the highlight to 0 on remount is the desired behavior.
  const searchTerm = $derived(getPaletteSearch());
  let activeIndex = $state(0);
  let inputEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();

  interface PaletteItem {
    command: CommandDef;
    name: string;
    description: string;
    categoryLabel: string;
  }

  const allItems: PaletteItem[] = $derived(
    ALL_COMMANDS.map((cmd) => ({
      command: cmd,
      name: t(cmd.i18nKey),
      description: cmd.descriptionKey ? t(cmd.descriptionKey) : '',
      categoryLabel: t(`menu.${cmd.category}`),
    })),
  );

  const filtered = $derived.by(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => {
      const haystack = [
        item.name,
        item.description,
        item.categoryLabel,
        item.command.id,
        item.command.shortcut ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  });

  const categoryOrder = ['file', 'edit', 'view', 'appearance', 'help'] as const;

  interface CategoryGroup {
    id: string;
    label: string;
    items: PaletteItem[];
    startIndex: number;
  }

  const grouped = $derived.by<CategoryGroup[]>(() => {
    const groups: CategoryGroup[] = [];
    let idx = 0;
    for (const cat of categoryOrder) {
      const items = filtered.filter((item) => item.command.category === cat);
      if (items.length > 0) {
        groups.push({ id: cat, label: t(`menu.${cat}`), items, startIndex: idx });
        idx += items.length;
      }
    }
    return groups;
  });

  const resultCount = $derived(filtered.length);

  $effect(() => {
    getPaletteSearch();
    activeIndex = 0;
  });

  $effect(() => {
    activeIndex;
    resultCount;
    queueMicrotask(() => {
      listEl?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  });

  function parseShortcut(shortcut: string): string[] {
    return shortcut
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (resultCount > 0) {
        activeIndex = Math.min(activeIndex + 1, resultCount - 1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[activeIndex]) executeItem(filtered[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Home') {
      e.preventDefault();
      activeIndex = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      activeIndex = Math.max(0, resultCount - 1);
    }
  }

  function executeItem(item: PaletteItem) {
    try {
      item.command.run();
    } catch (err) {
      log.error('Command execution failed', { commandId: item.command.id, ...errorFields(err) });
    }
    close();
  }

  // Fresh query on every open (matches pre-store behavior); the module store
  // only exists to survive the I18nBridge remount mid-session.
  function close(): void {
    clearPaletteSearch();
    onClose();
  }

  function handleOverlayKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
  }

  onMount(() => {
    inputEl?.focus();
    inputEl?.select();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="overlay"
  onclick={close}
  onkeydown={handleOverlayKeydown}
  role="dialog"
  aria-modal="true"
  aria-label={t('commandPalette.title')}
  tabindex="-1"
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="palette" onclick={(e) => e.stopPropagation()}>
    <header class="search-header">
      <div class="search-box">
        <Codicon name="command-palette" size={18} class="search-leading" />
        <input
          bind:this={inputEl}
          value={searchTerm}
          oninput={(e) => setPaletteSearch((e.target as HTMLInputElement).value)}
          onkeydown={handleKeydown}
          placeholder={t('commandPalette.placeholder')}
          class="search-input"
          spellcheck="false"
          autocomplete="off"
          aria-controls="command-palette-list"
          aria-activedescendant={resultCount > 0 ? `cmd-item-${activeIndex}` : undefined}
        />
        {#if searchTerm}
          <button
            type="button"
            class="clear-btn"
            onclick={() => {
              clearPaletteSearch();
              inputEl?.focus();
            }}
            aria-label={t('commandPalette.clear')}
          >
            <Codicon name="close" size={14} />
          </button>
        {/if}
      </div>
      <p class="search-hint">{t('commandPalette.hint')}</p>
    </header>

    <div id="command-palette-list" class="command-list" bind:this={listEl} role="listbox">
      {#each grouped as group (group.id)}
        <div class="category-block">
          <div class="category-header">
            <span class="category-label">{group.label}</span>
            <span class="category-count">{group.items.length}</span>
          </div>
          {#each group.items as item, i (item.command.id)}
            {@const idx = group.startIndex + i}
            <button
              id={`cmd-item-${idx}`}
              data-index={idx}
              class="command-item"
              class:active={idx === activeIndex}
              onmouseenter={() => {
                activeIndex = idx;
              }}
              onclick={() => executeItem(item)}
              role="option"
              aria-selected={idx === activeIndex}
            >
              <span class="icon-wrap" class:active={idx === activeIndex}>
                {#if item.command.icon}
                  <Codicon name={item.command.icon as CodiconName} size={16} />
                {:else}
                  <Codicon name="command" size={16} />
                {/if}
              </span>
              <div class="cmd-info">
                <span class="cmd-name">{item.name}</span>
                {#if item.description}
                  <span class="cmd-desc">{item.description}</span>
                {/if}
              </div>
              {#if item.command.shortcut}
                <span class="cmd-shortcut" aria-label={item.command.shortcut}>
                  {#each parseShortcut(item.command.shortcut) as key, ki (ki)}
                    <kbd>{key}</kbd>
                  {/each}
                </span>
              {/if}
            </button>
          {/each}
        </div>
      {/each}

      {#if resultCount === 0}
        <div class="empty-state">
          <Codicon name="search" size={28} />
          <p class="empty-title">{t('commandPalette.noResults')}</p>
          <p class="empty-desc">{t('commandPalette.noResultsHint')}</p>
        </div>
      {/if}
    </div>

    <footer class="palette-footer">
      <div class="footer-hints">
        <span class="hint"><kbd>?</kbd><kbd>?</kbd> {t('commandPalette.navigate')}</span>
        <span class="hint"><kbd>?</kbd> {t('commandPalette.execute')}</span>
        <span class="hint"><kbd>Esc</kbd> {t('commandPalette.close')}</span>
      </div>
      {#if resultCount > 0}
        <span class="result-badge">{t('commandPalette.resultCount', { count: resultCount })}</span>
      {/if}
    </footer>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 110;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: min(12vh, 96px) 24px 24px;
    background: rgba(15, 23, 42, 0.45);
    backdrop-filter: blur(5px);
  }

  .palette {
    width: min(640px, 100%);
    max-height: min(520px, calc(100vh - 120px));
    background: var(--wb-editor-background);
    border: 1px solid color-mix(in srgb, var(--wb-border) 85%, var(--wb-accent));
    border-radius: 14px;
    box-shadow:
      0 24px 64px rgba(0, 0, 0, 0.22),
      0 0 0 1px rgba(255, 255, 255, 0.04) inset;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: palette-in 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes palette-in {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .search-header {
    padding: 16px 16px 10px;
    border-bottom: 1px solid color-mix(in srgb, var(--wb-border) 70%, transparent);
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-editor-background) 94%, var(--wb-accent));
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--wb-border);
    background: var(--wb-editor-background);
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .search-box:focus-within {
    border-color: color-mix(in srgb, var(--wb-accent) 55%, var(--wb-border));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--wb-accent) 14%, transparent);
  }

  :global(.search-leading) {
    flex-shrink: 0;
    opacity: 0.55;
    color: var(--wb-accent);
  }

  .search-input {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    font-size: 16px;
    font-weight: 500;
    outline: none;
    font-family: var(--font-latin);
    letter-spacing: -0.01em;
    min-width: 0;
  }

  .search-input::placeholder {
    color: var(--wb-sidebar-foreground);
    opacity: 0.45;
    font-weight: 400;
  }

  .clear-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    cursor: pointer;
    opacity: 0.65;
    transition:
      opacity 0.12s,
      background 0.12s;
    flex-shrink: 0;
  }

  .clear-btn:hover {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }

  .search-hint {
    margin: 8px 4px 0;
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.65;
    line-height: 1.4;
  }

  .command-list {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
    min-height: 120px;
  }

  .category-block + .category-block {
    margin-top: 4px;
  }

  .category-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px 4px;
    position: sticky;
    top: 0;
    z-index: 1;
    background: color-mix(in srgb, var(--wb-editor-background) 92%, transparent);
    backdrop-filter: blur(6px);
  }

  .category-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--wb-sidebar-foreground);
    opacity: 0.72;
  }

  .category-count {
    font-size: 10px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--wb-border) 50%, transparent);
    color: var(--wb-sidebar-foreground);
    opacity: 0.8;
  }

  .command-item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 9px 10px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground);
    cursor: pointer;
    border-radius: 10px;
    text-align: left;
    transition:
      background 0.1s,
      transform 0.1s;
    position: relative;
  }

  .command-item:hover {
    background: var(--wb-list-hover-background);
  }

  .command-item.active {
    background: color-mix(in srgb, var(--wb-accent) 12%, var(--wb-list-hover-background));
  }

  .icon-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    flex-shrink: 0;
    background: color-mix(in srgb, var(--wb-border) 45%, transparent);
    color: var(--wb-sidebar-foreground);
    transition:
      background 0.12s,
      color 0.12s;
  }

  .icon-wrap.active {
    background: color-mix(in srgb, var(--wb-accent) 18%, var(--wb-editor-background));
    color: var(--wb-accent);
  }

  .cmd-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .cmd-name {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.01em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmd-desc {
    font-size: 12px;
    line-height: 1.35;
    color: var(--wb-sidebar-foreground);
    opacity: 0.78;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .command-item.active .cmd-desc {
    opacity: 0.9;
  }

  .cmd-shortcut {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .cmd-shortcut kbd,
  .footer-hints kbd,
  .hint kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--wb-border) 80%, transparent);
    background: color-mix(in srgb, var(--wb-editor-background) 80%, var(--wb-border));
    color: var(--wb-sidebar-foreground);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 10px;
    font-weight: 600;
    line-height: 1;
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.06);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 48px 24px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.55;
    text-align: center;
  }

  .empty-title {
    margin: 4px 0 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--wb-editor-foreground);
    opacity: 0.85;
  }

  .empty-desc {
    margin: 0;
    font-size: 12px;
    max-width: 280px;
    line-height: 1.5;
    opacity: 0.75;
  }

  .palette-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-top: 1px solid color-mix(in srgb, var(--wb-border) 70%, transparent);
    background: color-mix(in srgb, var(--wb-editor-background) 96%, var(--wb-border));
    flex-shrink: 0;
  }

  .footer-hints {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
  }

  .hint {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--wb-sidebar-foreground);
    opacity: 0.75;
  }

  .result-badge {
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    padding: 4px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--wb-accent) 12%, transparent);
    color: var(--wb-accent);
    white-space: nowrap;
    flex-shrink: 0;
  }
</style>
