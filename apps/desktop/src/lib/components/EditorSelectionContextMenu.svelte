<script lang="ts">
  /**
   * Floating context menu for editor text selection — aligned with Crepe AI / modern rounded style.
   */

  import { onMount } from 'svelte';
  import Codicon from '../ui/Codicon.svelte';
  import type { CodiconName } from '../ui/codicon-map';
  import { t } from '@nexus-note/i18n';

  interface MenuItem {
    id: string;
    label: string;
    icon: CodiconName;
    shortcut?: string;
  }

  interface Props {
    x: number;
    y: number;
    onCopy: () => void;
    onAddToChat: () => void;
    onAiRewrite: () => void;
    onClose: () => void;
  }

  let { x, y, onCopy, onAddToChat, onAiRewrite, onClose }: Props = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  let posX = $state(0);
  let posY = $state(0);

  const items = $derived<MenuItem[]>([
    {
      id: 'copy',
      label: t('editor.contextMenu.copy'),
      icon: 'copy',
      shortcut: 'Ctrl+C',
    },
    {
      id: 'addToChat',
      label: t('editor.contextMenu.addToChat'),
      icon: 'comment-discussion',
    },
    {
      id: 'aiRewrite',
      label: t('editor.contextMenu.aiRewrite'),
      icon: 'sparkle',
      shortcut: 'Ctrl+K',
    },
  ]);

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

  function handleSelect(id: string) {
    if (id === 'copy') onCopy();
    else if (id === 'addToChat') onAddToChat();
    else if (id === 'aiRewrite') onAiRewrite();
    onClose();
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
    window.addEventListener('pointerdown', handleWindowPointerDown, true);
    window.addEventListener('keydown', handleWindowKeydown, true);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
      window.removeEventListener('keydown', handleWindowKeydown, true);
      window.removeEventListener('scroll', onClose, true);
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
  bind:this={menuEl}
  class="editor-selection-menu animate-slide-up-subtle"
  style="left: {posX}px; top: {posY}px;"
  role="menu"
  tabindex="0"
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
>
  {#each items as item (item.id)}
    <button
      type="button"
      class="menu-item"
      class:ai-item={item.id === 'aiRewrite'}
      role="menuitem"
      onclick={() => handleSelect(item.id)}
    >
      <span class="menu-item-icon" class:ai-icon={item.id === 'aiRewrite'}>
        <Codicon name={item.icon} size={14} />
      </span>
      <span class="menu-item-label">{item.label}</span>
      <span class="menu-item-spacer"></span>
      {#if item.shortcut}
        <span class="menu-item-shortcut">{item.shortcut}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .editor-selection-menu {
    position: fixed;
    z-index: 300;
    border-radius: 12px;
    box-shadow: 0 4px 16px 0 rgba(0, 0, 0, 0.08), 0 1px 4px 0 rgba(0, 0, 0, 0.04);
    padding: 6px;
    min-width: 210px;
    max-width: 320px;
    background: var(--crepe-color-surface, var(--wb-menu-background, var(--color-bg)));
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 35%, transparent);
    user-select: none;
  }

  :global(.dark) .editor-selection-menu,
  :global([data-theme='dark']) .editor-selection-menu {
    border-color: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 75%, transparent);
    box-shadow: 0 6px 20px 0 rgba(0, 0, 0, 0.35);
  }

  .menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 7px 10px;
    border: none;
    background: transparent;
    color: var(--crepe-color-on-surface, var(--wb-editor-foreground, var(--color-fg)));
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    text-align: left;
    cursor: pointer;
    border-radius: 8px;
    gap: 10px;
    box-sizing: border-box;
    transition: all 0.15s ease;
  }

  .menu-item:hover {
    background: var(
      --crepe-color-hover,
      var(--wb-list-hover-background, color-mix(in srgb, var(--color-fg, #000) 5%, transparent))
    );
  }

  .menu-item-icon {
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.7;
    border-radius: 6px;
    transition: all 0.15s ease;
  }

  .menu-item-icon.ai-icon {
    opacity: 1;
    color: #6366f1;
    background: rgba(99, 102, 241, 0.12);
  }

  :global(.dark) .menu-item-icon.ai-icon,
  :global([data-theme='dark']) .menu-item-icon.ai-icon {
    color: #a5b4fc;
    background: rgba(99, 102, 241, 0.25);
  }

  .menu-item.ai-item:hover .menu-item-icon.ai-icon {
    background: rgba(99, 102, 241, 0.2);
  }

  .menu-item-label {
    flex: 0 1 auto;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .menu-item-spacer {
    flex: 1;
    min-width: 16px;
  }

  .menu-item-shortcut {
    font-size: 11px;
    font-family: var(--font-mono, monospace);
    font-weight: 500;
    opacity: 0.6;
    white-space: nowrap;
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--color-fg, #000) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-fg, #000) 8%, transparent);
  }
</style>
