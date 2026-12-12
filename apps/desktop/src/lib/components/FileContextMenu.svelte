<script lang="ts">
  /**
   * FileContextMenu — right-click context menu for workspace files and folders.
   * Matches the visual design of TabContextMenu and EditorSelectionContextMenu.
   */

  import { onMount } from 'svelte';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';

  export interface FileContextMenuTarget {
    name: string;
    path: string;
    isDir: boolean;
    depth?: number;
  }

  interface Props {
    x: number;
    y: number;
    target: FileContextMenuTarget;
    workspaceRoot?: string;
    onClose: () => void;
    onOpen?: (target: FileContextMenuTarget) => void;
    onRevealInExplorer: (target: FileContextMenuTarget) => void;
    onNewFile: (target: FileContextMenuTarget) => void;
    onNewFolder: (target: FileContextMenuTarget) => void;
    onRename?: (target: FileContextMenuTarget) => void;
    onDuplicate?: (target: FileContextMenuTarget) => void;
    onDelete?: (target: FileContextMenuTarget) => void;
    onCopyFullPath: (target: FileContextMenuTarget) => void;
    onCopyRelativePath?: (target: FileContextMenuTarget) => void;
    onAddToChat?: (target: FileContextMenuTarget) => void;
  }

  let {
    x,
    y,
    target,
    onClose,
    onOpen,
    onRevealInExplorer,
    onNewFile,
    onNewFolder,
    onRename,
    onDuplicate,
    onDelete,
    onCopyFullPath,
    onCopyRelativePath,
    onAddToChat,
  }: Props = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  let posX = $state(0);
  let posY = $state(0);

  const isFolder = $derived(target.isDir);
  const isRoot = $derived(target.depth !== undefined && target.depth < 0);

  function trigger(action?: (t: FileContextMenuTarget) => void) {
    if (action) {
      action(target);
    }
    onClose();
  }

  function clampPosition() {
    if (!menuEl) return;
    const rect = menuEl.getBoundingClientRect();
    const margin = 8;
    let nextX = x;
    let nextY = y;
    if (nextX + rect.width > window.innerWidth - margin) {
      nextX = window.innerWidth - rect.width - margin;
    }
    if (nextY + rect.height > window.innerHeight - margin) {
      nextY = window.innerHeight - rect.height - margin;
    }
    posX = Math.max(margin, nextX);
    posY = Math.max(margin, nextY);
  }

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (menuEl?.contains(e.target as Node)) return;
    onClose();
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onClose();
  }

  onMount(() => {
    requestAnimationFrame(clampPosition);
    const timer = setTimeout(() => {
      window.addEventListener('pointerdown', handleWindowPointerDown, true);
      window.addEventListener('keydown', handleWindowKeydown, true);
      window.addEventListener('resize', onClose);
    }, 30);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
      window.removeEventListener('keydown', handleWindowKeydown, true);
      window.removeEventListener('resize', onClose);
    };
  });

  $effect(() => {
    posX = x;
    posY = y;
    requestAnimationFrame(clampPosition);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  use:portal
  bind:this={menuEl}
  class="file-context-menu animate-slide-up-subtle"
  style="left: {posX}px; top: {posY}px;"
  role="menu"
  tabindex="0"
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
>
  {#if !isFolder && onOpen}
    <button
      type="button"
      class="menu-item"
      role="menuitem"
      onclick={() => trigger(onOpen)}
    >
      <span class="menu-item-icon">
        <Codicon name="file" size={14} />
      </span>
      <span class="menu-item-label">{t('fileContextMenu.open')}</span>
    </button>
  {/if}

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => trigger(onRevealInExplorer)}
  >
    <span class="menu-item-icon">
      <Codicon name="folder-open" size={14} />
    </span>
    <span class="menu-item-label">{t('fileContextMenu.revealInExplorer')}</span>
  </button>

  <div class="menu-divider"></div>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => trigger(onNewFile)}
  >
    <span class="menu-item-icon">
      <Codicon name="new-file" size={14} />
    </span>
    <span class="menu-item-label">{t('fileContextMenu.newFile')}</span>
  </button>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => trigger(onNewFolder)}
  >
    <span class="menu-item-icon">
      <Codicon name="folder" size={14} />
    </span>
    <span class="menu-item-label">{t('fileContextMenu.newFolder')}</span>
  </button>

  {#if !isRoot}
    <div class="menu-divider"></div>

    {#if onRename}
      <button
        type="button"
        class="menu-item"
        role="menuitem"
        onclick={() => trigger(onRename)}
      >
        <span class="menu-item-icon">
          <Codicon name="pencil" size={14} />
        </span>
        <span class="menu-item-label">{t('fileContextMenu.rename')}</span>
      </button>
    {/if}

    {#if !isFolder && onDuplicate}
      <button
        type="button"
        class="menu-item"
        role="menuitem"
        onclick={() => trigger(onDuplicate)}
      >
        <span class="menu-item-icon">
          <Codicon name="copy" size={14} />
        </span>
        <span class="menu-item-label">{t('fileContextMenu.duplicate')}</span>
      </button>
    {/if}

    {#if onDelete}
      <button
        type="button"
        class="menu-item danger"
        role="menuitem"
        onclick={() => trigger(onDelete)}
      >
        <span class="menu-item-icon">
          <Codicon name="trash" size={14} />
        </span>
        <span class="menu-item-label">{t('fileContextMenu.delete')}</span>
      </button>
    {/if}
  {/if}

  <div class="menu-divider"></div>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => trigger(onCopyFullPath)}
  >
    <span class="menu-item-icon">
      <Codicon name="copy" size={14} />
    </span>
    <span class="menu-item-label">{t('fileContextMenu.copyPath')}</span>
  </button>

  {#if onCopyRelativePath}
    <button
      type="button"
      class="menu-item"
      role="menuitem"
      onclick={() => trigger(onCopyRelativePath)}
    >
      <span class="menu-item-icon">
        <Codicon name="copy" size={14} />
      </span>
      <span class="menu-item-label">{t('fileContextMenu.copyRelativePath')}</span>
    </button>
  {/if}

  {#if onAddToChat}
    <div class="menu-divider"></div>

    <button
      type="button"
      class="menu-item"
      role="menuitem"
      onclick={() => trigger(onAddToChat)}
    >
      <span class="menu-item-icon">
        <Codicon name="sparkle" size={14} />
      </span>
      <span class="menu-item-label">{t('fileContextMenu.addToChat')}</span>
    </button>
  {/if}
</div>

<style>
  .file-context-menu {
    position: fixed;
    z-index: 1000;
    border-radius: 12px;
    box-shadow: 0 4px 16px 0 rgba(0, 0, 0, 0.08), 0 1px 4px 0 rgba(0, 0, 0, 0.04);
    padding: 6px;
    min-width: 190px;
    max-width: 300px;
    background: var(--crepe-color-surface, var(--wb-menu-background, var(--wb-editor-background, #fff)));
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 45%, transparent);
    user-select: none;
  }

  :global(.dark) .file-context-menu,
  :global([data-theme='dark']) .file-context-menu {
    border-color: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 75%, transparent);
    box-shadow: 0 6px 20px 0 rgba(0, 0, 0, 0.35);
  }

  .menu-divider {
    height: 1px;
    margin: 4px 6px;
    background: color-mix(in srgb, var(--wb-border, #d0d7de) 60%, transparent);
  }

  .menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 7px 10px;
    border: none;
    background: transparent;
    color: var(--crepe-color-on-surface, var(--wb-editor-foreground, var(--color-fg, #333)));
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    text-align: left;
    cursor: pointer;
    border-radius: 8px;
    gap: 10px;
    box-sizing: border-box;
    transition: all 0.12s ease;
  }

  .menu-item:hover:not(:disabled) {
    background: var(
      --crepe-color-hover,
      var(--wb-list-hover-background, color-mix(in srgb, var(--color-fg, #000) 6%, transparent))
    );
  }

  .menu-item:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }

  .menu-item.danger:hover:not(:disabled) {
    color: #ef4444;
    background: color-mix(in srgb, #ef4444 10%, transparent);
  }

  .menu-item-icon {
    width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.7;
    border-radius: 4px;
    transition: all 0.12s ease;
  }

  .menu-item-label {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
