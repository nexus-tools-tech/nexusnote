<script lang="ts">
  /**
   * TabContextMenu — right-click context menu for editor tabs.
   * Matches the visual design of EditorSelectionContextMenu and workbench menus.
   */

  import { onMount } from 'svelte';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import { invoke } from '@nexus-note/ipc';
  import {
    getTabs,
    closeTabWithConfirm,
    closeOtherTabsWithConfirm,
    closeTabsToLeftWithConfirm,
    closeTabsToRightWithConfirm,
    closeAllTabsWithConfirm,
  } from '../stores/doc-model.svelte';
  import { closeAgentReview } from '../stores/agent-review.svelte';
  import { isAgentReviewTab } from '../agent/review-tab';

  interface Props {
    x: number;
    y: number;
    tabId: string;
    onClose: () => void;
  }

  let { x, y, tabId, onClose }: Props = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  let posX = $state(0);
  let posY = $state(0);

  const tabs = $derived(getTabs());
  const currentTab = $derived(tabs.find((t) => t.id === tabId));
  const tabIndex = $derived(tabs.findIndex((t) => t.id === tabId));
  const hasPath = $derived(Boolean(currentTab?.path && currentTab.path.length > 0));
  const isAgentTab = $derived(Boolean(currentTab && isAgentReviewTab(currentTab)));

  const canCloseLeft = $derived(tabIndex > 0);
  const canCloseRight = $derived(tabIndex >= 0 && tabIndex < tabs.length - 1);
  const canCloseOthers = $derived(tabs.length > 1);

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

  async function handleCopyFullPath() {
    if (!currentTab?.path) return;
    try {
      await navigator.clipboard.writeText(currentTab.path);
    } catch {
      /* clipboard error */
    }
    onClose();
  }

  async function handleRevealInExplorer() {
    if (!currentTab?.path) return;
    try {
      await invoke('show_in_folder', { path: currentTab.path });
    } catch (e) {
      console.warn('Failed to reveal file in folder', e);
    }
    onClose();
  }

  async function handleCloseThis() {
    onClose();
    if (isAgentTab) {
      closeAgentReview();
      return;
    }
    await closeTabWithConfirm(tabId);
  }

  async function handleCloseOthers() {
    onClose();
    await closeOtherTabsWithConfirm(tabId);
  }

  async function handleCloseToLeft() {
    onClose();
    await closeTabsToLeftWithConfirm(tabId);
  }

  async function handleCloseToRight() {
    onClose();
    await closeTabsToRightWithConfirm(tabId);
  }

  async function handleCloseAll() {
    onClose();
    await closeAllTabsWithConfirm();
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
  class="tab-context-menu animate-slide-up-subtle"
  style="left: {posX}px; top: {posY}px;"
  role="menu"
  tabindex="0"
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
>
  <button
    type="button"
    class="menu-item"
    role="menuitem"
    disabled={!hasPath}
    onclick={handleCopyFullPath}
  >
    <span class="menu-item-icon">
      <Codicon name="copy" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.copyFullPath')}</span>
  </button>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    disabled={!hasPath}
    onclick={handleRevealInExplorer}
  >
    <span class="menu-item-icon">
      <Codicon name="folder-open" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.revealInExplorer')}</span>
  </button>

  <div class="menu-divider"></div>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={handleCloseThis}
  >
    <span class="menu-item-icon">
      <Codicon name="close" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.close')}</span>
  </button>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    disabled={!canCloseOthers}
    onclick={handleCloseOthers}
  >
    <span class="menu-item-icon">
      <Codicon name="close" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.closeOthers')}</span>
  </button>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    disabled={!canCloseLeft}
    onclick={handleCloseToLeft}
  >
    <span class="menu-item-icon">
      <Codicon name="chevron-left" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.closeToLeft')}</span>
  </button>

  <button
    type="button"
    class="menu-item"
    role="menuitem"
    disabled={!canCloseRight}
    onclick={handleCloseToRight}
  >
    <span class="menu-item-icon">
      <Codicon name="chevron-right" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.closeToRight')}</span>
  </button>

  <div class="menu-divider"></div>

  <button
    type="button"
    class="menu-item danger"
    role="menuitem"
    onclick={handleCloseAll}
  >
    <span class="menu-item-icon">
      <Codicon name="trash" size={14} />
    </span>
    <span class="menu-item-label">{t('tabContextMenu.closeAll')}</span>
  </button>
</div>

<style>
  .tab-context-menu {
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

  :global(.dark) .tab-context-menu,
  :global([data-theme='dark']) .tab-context-menu {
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
