<script lang="ts">
  /**
   * TabList — unified tab bar component.
   *
   * Used by: side panel view switcher, document tabs (via TabBar), settings tabs.
   * Consumes workbench CSS variables for theming.
   *
   * Tab close must be a real <button> sibling — never nest interactive controls
   * inside the tab row (invalid HTML; WebView2 drops inner clicks).
   */

  import Codicon from './Codicon.svelte';
  import { t } from '@nexus-note/i18n';

  interface Tab {
    id: string;
    label: string;
    icon?: string;
    /** Optional badge count. */
    badge?: number;
    /** Show dirty indicator dot (document tabs). */
    dirty?: boolean;
    /** External change conflict pending resolution. */
    conflict?: boolean;
    /** External change notification pending confirmation. */
    externalModified?: boolean;
    /** Tab content is actively loading. */
    loading?: boolean;
  }

  interface Props {
    tabs: Tab[];
    activeId: string;
    onSelect: (id: string) => void;
    /** Variant: 'default' (underlined) or 'pills' */
    variant?: 'default' | 'pills';
    /** Show close buttons on tabs. */
    showClose?: boolean;
    /** Called when a tab's close button is clicked. */
    onClose?: (id: string) => void;
    /** Called when a tab is right-clicked. */
    onContextMenu?: (e: MouseEvent, id: string) => void;
  }

  let {
    tabs,
    activeId,
    onSelect,
    variant = 'default',
    showClose = false,
    onClose,
    onContextMenu,
  }: Props = $props();

  function selectTab(id: string): void {
    onSelect(id);
  }

  function handleTabKeydown(e: KeyboardEvent, id: string): void {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectTab(id);
    }
  }

  function handleClose(e: PointerEvent, id: string): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onClose?.(id);
  }
</script>

<div class="tab-list" class:pills={variant === 'pills'} role="tablist">
  {#each tabs as tab}
    <div
      class="tab-item"
      class:active={tab.id === activeId}
      class:pills={variant === 'pills'}
      class:with-close={showClose}
      role="tab"
      tabindex={tab.id === activeId ? 0 : -1}
      aria-selected={tab.id === activeId}
      onclick={() => selectTab(tab.id)}
      onkeydown={(e) => handleTabKeydown(e, tab.id)}
      oncontextmenu={(e) => {
        if (onContextMenu) {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e, tab.id);
        }
      }}
    >
      {#if tab.loading}
        <span class="tab-loading" aria-label={t('common.loading')}>
          <Codicon name="loading" size={12} class="spin" />
        </span>
      {:else if tab.icon}
        <span class="tab-icon"><Codicon name={tab.icon} size={13} /></span>
      {/if}
      <span class="tab-label">{tab.label}</span>
      {#if tab.conflict}
        <span class="tab-conflict" aria-label={t('tabList.conflict')}>
          <Codicon name="warning" size={12} />
        </span>
      {:else if tab.externalModified}
        <span class="tab-external-modified" aria-label={t('externalChange.fileModified')}>
          <Codicon name="circle-outline" size={10} />
        </span>
      {/if}
      {#if tab.dirty}
        <span class="tab-dirty" aria-label={t('tabList.unsavedChanges')}>
          <Codicon name="circle-filled" size={6} />
        </span>
      {/if}
      {#if showClose}
        <button
          type="button"
          class="tab-close"
          onpointerdown={(e) => handleClose(e, tab.id)}
          onclick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          aria-label={t('tabList.closeTab')}
        >
          <Codicon name="close" size={10} />
        </button>
      {/if}
      {#if tab.badge !== undefined && tab.badge > 0}
        <span class="tab-badge">{tab.badge}</span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .tab-list {
    display: flex;
    border-bottom: 1px solid var(--wb-border);
    flex-shrink: 0;
  }

  .tab-list.pills {
    border-bottom: none;
    gap: 4px;
    padding: 4px 8px;
  }

  .tab-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    opacity: 0.6;
    transition:
      opacity 0.15s,
      background 0.15s,
      border-color 0.15s;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
    flex-shrink: 0;
    position: relative;
    outline: none;
  }

  .tab-item:hover {
    opacity: 0.9;
    background: rgba(128, 128, 128, 0.08);
  }

  .tab-item.active {
    opacity: 1;
    background: var(--wb-tab-active-background, var(--wb-editor-background));
    border-bottom-color: transparent;
    border-top: 1px solid var(--wb-border);
    color: var(--wb-editor-foreground);
  }

  .tab-item.pills {
    flex: 0;
    border-bottom: none;
    border-radius: 4px;
    padding: 4px 12px;
  }

  .tab-item.pills.active {
    background: var(--wb-list-active-selection-background);
    border-bottom-color: transparent;
  }

  .tab-item.with-close {
    padding-right: 6px;
  }

  .tab-icon {
    font-size: 14px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  .tab-label {
    text-overflow: ellipsis;
    overflow: hidden;
  }

  .tab-dirty {
    color: var(--wb-accent);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    line-height: 1;
  }

  .tab-conflict {
    color: var(--wb-editorWarning-foreground, #e5a50a);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    line-height: 1;
  }

  :global(.spin) {
    animation: tab-spin 1s linear infinite;
  }
  @keyframes tab-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .tab-loading {
    color: var(--wb-accent, #3b82f6);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    line-height: 1;
    margin-right: 4px;
  }

  .tab-external-modified {
    color: var(--wb-editorWarning-foreground, #e5a50a);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    line-height: 1;
  }

  .tab-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 0;
    margin: 0;
    border: none;
    background: transparent;
    color: inherit;
    border-radius: 3px;
    opacity: 0;
    flex-shrink: 0;
    cursor: pointer;
    pointer-events: auto;
    touch-action: manipulation;
    transition:
      opacity 0.15s,
      background 0.15s;
  }

  .tab-item:hover .tab-close,
  .tab-item.active .tab-close {
    opacity: 0.5;
  }

  .tab-close:hover {
    opacity: 1 !important;
    background: rgba(128, 128, 128, 0.2);
  }

  .tab-badge {
    font-size: 10px;
    font-weight: 600;
    background: var(--wb-accent);
    color: white;
    padding: 1px 5px;
    border-radius: 8px;
    min-width: 16px;
    text-align: center;
  }
</style>
