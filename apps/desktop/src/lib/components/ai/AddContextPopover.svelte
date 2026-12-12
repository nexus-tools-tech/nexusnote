<script lang="ts">
  /**
   * AddContextPopover — popover menu for adding workspace files/folders or local files/folders as context.
   * Matches the visual design in the screenshot and Opencode's attachment model.
   */

  import { onMount } from 'svelte';
  import Codicon from '../../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import { invoke } from '@nexus-note/ipc';
  import { getCurrentWorkspace } from '../../stores/file-system.svelte';
  import type { AttachedContextItem } from '@nexus-note/ai';

  interface Props {
    triggerEl: HTMLElement | undefined;
    onClose: () => void;
    onAddFile: (item: AttachedContextItem) => void;
    onRemoveFile: (path: string) => void;
    isAttached: (path: string) => boolean;
  }

  let { triggerEl, onClose, onAddFile, onRemoveFile, isAttached }: Props = $props();

  let popoverEl: HTMLDivElement | undefined = $state();
  let popoverStyle = $state('');
  let searchFilter = $state('');
  let isLoading = $state(false);

  interface WorkspaceEntry {
    name: string;
    path: string;
    relPath: string;
    isDir: boolean;
  }

  let workspaceEntries = $state<WorkspaceEntry[]>([]);

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  function placePopover() {
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const width = 280;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const gap = 8;
    popoverStyle = [
      'position: fixed',
      `left: ${left}px`,
      `bottom: ${Math.max(8, window.innerHeight - rect.top + gap)}px`,
      `width: ${width}px`,
      'z-index: 100000',
    ].join('; ');
  }

  async function loadWorkspaceEntries() {
    const ws = getCurrentWorkspace();
    if (!ws || ws.kind !== 'folder') {
      workspaceEntries = [];
      return;
    }
    isLoading = true;
    const root = ws.path;
    const results: WorkspaceEntry[] = [];

    async function walk(dir: string, rel: string, depth: number) {
      if (depth > 2 || results.length > 200) return;
      try {
        const entries = await invoke<Array<{ name: string; path: string; isDir: boolean }>>('read_dir', { path: dir });
        for (const e of entries) {
          if (e.name.startsWith('.') && e.name !== '.env') continue;
          if (e.name === 'node_modules' || e.name === 'target' || e.name === 'dist' || e.name === '.git') continue;
          const entryRel = rel ? `${rel}/${e.name}` : e.name;
          results.push({
            name: e.name,
            path: e.path,
            relPath: entryRel,
            isDir: e.isDir,
          });
          if (e.isDir && depth < 2) {
            await walk(e.path, entryRel, depth + 1);
          }
        }
      } catch {
        /* ignore */
      }
    }

    await walk(root, '', 0);
    workspaceEntries = results;
    isLoading = false;
  }

  const filteredEntries = $derived.by(() => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return workspaceEntries;
    return workspaceEntries.filter(
      (e) => e.name.toLowerCase().includes(q) || e.relPath.toLowerCase().includes(q),
    );
  });

  async function handlePickFiles() {
    onClose();
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        title: t('ai.composer.addFiles'),
        multiple: true,
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      const ws = getCurrentWorkspace();
      for (const p of paths) {
        if (typeof p !== 'string') continue;
        const name = p.split(/[/\\]/).filter(Boolean).pop() ?? p;
        let relPath = name;
        if (ws && p.startsWith(ws.path)) {
          relPath = p.slice(ws.path.length).replace(/^[/\\]+/, '').replace(/\\/g, '/');
        }
        onAddFile({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'file',
          path: p,
          name,
          relativePath: relPath,
        });
      }
    } catch (e) {
      console.warn('Failed to pick files', e);
    }
  }

  async function handlePickFolder() {
    onClose();
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        title: t('ai.composer.addFolder'),
        directory: true,
        multiple: false,
      });
      if (!selected || typeof selected !== 'string') return;
      const p = selected;
      const name = p.split(/[/\\]/).filter(Boolean).pop() ?? p;
      const ws = getCurrentWorkspace();
      let relPath = name;
      if (ws && p.startsWith(ws.path)) {
        relPath = p.slice(ws.path.length).replace(/^[/\\]+/, '').replace(/\\/g, '/');
      }
      onAddFile({
        id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'folder',
        path: p,
        name,
        relativePath: relPath,
      });
    } catch (e) {
      console.warn('Failed to pick folder', e);
    }
  }

  function handleToggleItem(item: WorkspaceEntry) {
    if (isAttached(item.path)) {
      onRemoveFile(item.path);
    } else {
      onAddFile({
        id: `${item.isDir ? 'folder' : 'file'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: item.isDir ? 'folder' : 'file',
        path: item.path,
        name: item.name,
        relativePath: item.relPath,
      });
    }
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (popoverEl?.contains(e.target as Node) || triggerEl?.contains(e.target as Node)) {
      return;
    }
    onClose();
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onClose();
  }

  onMount(() => {
    placePopover();
    void loadWorkspaceEntries();
    window.addEventListener('pointerdown', handleWindowPointerDown, true);
    window.addEventListener('keydown', handleWindowKeydown, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
      window.removeEventListener('keydown', handleWindowKeydown, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  });
</script>

<div
  use:portal
  bind:this={popoverEl}
  class="add-context-popover animate-slide-up-subtle"
  style={popoverStyle}
  role="dialog"
  tabindex="-1"
  aria-label={t('ai.composer.addContext')}
>
  <div class="popover-header">
    <span class="header-title">{t('ai.composer.addContext')}</span>
  </div>

  <div class="popover-actions">
    <button type="button" class="popover-action-btn" onclick={handlePickFiles}>
      <span class="action-icon"><Codicon name="file" size={14} /></span>
      <span class="action-label">{t('ai.composer.addFiles')}</span>
    </button>
    <button type="button" class="popover-action-btn" onclick={handlePickFolder}>
      <span class="action-icon"><Codicon name="folder" size={14} /></span>
      <span class="action-label">{t('ai.composer.addFolder')}</span>
    </button>
  </div>

  {#if workspaceEntries.length > 0 || isLoading}
    <div class="popover-divider"></div>
    <div class="workspace-section">
      <div class="popover-header">
        <span class="header-title">{t('ai.composer.workspaceContext')}</span>
      </div>
      <div class="search-box">
        <span class="search-icon"><Codicon name="search" size={12} /></span>
        <input
          type="text"
          class="search-input"
          placeholder={t('ai.composer.searchWorkspace')}
          bind:value={searchFilter}
          onkeydown={(e) => e.stopPropagation()}
        />
        {#if searchFilter}
          <button type="button" class="clear-search" onclick={() => (searchFilter = '')}>
            <Codicon name="close" size={10} />
          </button>
        {/if}
      </div>

      <div class="workspace-items-list">
        {#each filteredEntries as item (item.path)}
          <button
            type="button"
            class="workspace-item"
            class:is-attached={isAttached(item.path)}
            onclick={() => handleToggleItem(item)}
          >
            <span class="item-icon">
              <Codicon name={item.isDir ? 'folder' : 'file'} size={13} />
            </span>
            <div class="item-info">
              <span class="item-name">{item.name}</span>
              {#if item.relPath !== item.name}
                <span class="item-rel">{item.relPath}</span>
              {/if}
            </div>
            {#if isAttached(item.path)}
              <span class="item-check"><Codicon name="check" size={12} /></span>
            {/if}
          </button>
        {/each}
        {#if filteredEntries.length === 0 && !isLoading}
          <div class="empty-list">{t('ai.composer.noMatches')}</div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .add-context-popover {
    border-radius: 12px;
    background: var(--crepe-color-surface, var(--wb-menu-background, var(--wb-editor-background, #252526)));
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 45%, transparent);
    box-shadow: 0 8px 24px 0 rgba(0, 0, 0, 0.28), 0 2px 6px 0 rgba(0, 0, 0, 0.12);
    padding: 6px;
    box-sizing: border-box;
    user-select: none;
  }

  :global(.dark) .add-context-popover,
  :global([data-theme='dark']) .add-context-popover {
    border-color: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 75%, transparent);
    box-shadow: 0 10px 30px 0 rgba(0, 0, 0, 0.45);
  }

  .popover-header {
    padding: 6px 8px 4px;
  }

  .header-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--wb-tab-inactive-foreground, #888888);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .popover-actions {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;
  }

  .popover-action-btn {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 7px 10px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    border-radius: 8px;
    transition: all 0.12s ease;
  }

  .popover-action-btn:hover {
    background: var(--wb-list-hover-background, color-mix(in srgb, var(--color-fg, #fff) 8%, transparent));
    color: var(--wb-editor-foreground, #ffffff);
  }

  .action-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    opacity: 0.8;
  }

  .action-label {
    flex: 1;
  }

  .popover-divider {
    height: 1px;
    margin: 6px 4px;
    background: color-mix(in srgb, var(--wb-border, #444) 60%, transparent);
  }

  .workspace-section {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    background: var(--wb-input-background, color-mix(in srgb, var(--wb-editor-background, #1e1e1e) 80%, black));
    border: 1px solid var(--wb-border, #3c3c3c);
    border-radius: 6px;
    margin: 2px 2px 4px;
  }

  .search-icon {
    opacity: 0.5;
    display: flex;
    align-items: center;
  }

  .search-input {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--wb-input-foreground, var(--wb-editor-foreground, #ffffff));
    font-size: 12px;
    outline: none;
    min-width: 0;
  }

  .search-input::placeholder {
    color: var(--wb-tab-inactive-foreground, #777);
  }

  .clear-search {
    border: none;
    background: transparent;
    color: var(--wb-tab-inactive-foreground, #888);
    cursor: pointer;
    padding: 2px;
    display: flex;
    align-items: center;
    border-radius: 3px;
  }

  .clear-search:hover {
    color: var(--wb-editor-foreground, #fff);
  }

  .workspace-items-list {
    max-height: 190px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-right: 2px;
  }

  .workspace-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 8px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    border-radius: 6px;
    transition: all 0.12s ease;
  }

  .workspace-item:hover {
    background: var(--wb-list-hover-background, color-mix(in srgb, var(--color-fg, #fff) 7%, transparent));
  }

  .workspace-item.is-attached {
    background: color-mix(in srgb, var(--wb-accent, #007acc) 15%, transparent);
    color: var(--wb-accent, #007acc);
  }

  .item-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    opacity: 0.75;
    flex-shrink: 0;
  }

  .item-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .item-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }

  .item-rel {
    font-size: 10px;
    opacity: 0.55;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item-check {
    display: flex;
    align-items: center;
    color: var(--wb-accent, #007acc);
    flex-shrink: 0;
  }

  .empty-list {
    padding: 12px 8px;
    font-size: 11.5px;
    color: var(--wb-tab-inactive-foreground, #888);
    text-align: center;
  }
</style>
