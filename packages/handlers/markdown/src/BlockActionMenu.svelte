<script lang="ts">
  /**
   * Block action menu —MarkText paragraph-front-menu parity for Milkdown.
   *
   * Form mirrors MarkText: Duplicate / Turn Into flyout / New Paragraph /
   * Delete, plus type-specific flyouts (Table, Language) and PreviewToolBar
   * rows (Edit/Remove) for math/html. Opened from a click on the drag grip
   * (dragging itself is never intercepted) or a right-click on a block.
   * Single-action: any successful action closes the menu, like MarkText.
   */

  import { onMount } from 'svelte';
  import type { Component } from 'svelte';
  import {
    searchCodeLanguages,
    turnIntoTargets,
    type BlockInfo,
    type BlockTarget,
    type EditorHandle,
  } from '@nexus-note/nexus-engine';
  import { t } from '@nexus-note/i18n';
  import { errorFields, journalInfo, journalWarn } from '@nexus-note/logger';

  interface Props {
    x: number;
    y: number;
    handle: EditorHandle;
    info: BlockInfo;
    Codicon: Component<{ name: string; size?: number; class?: string }>;
    onClose: () => void;
  }

  let { x, y, handle, info, Codicon, onClose }: Props = $props();

  let menuEl: HTMLDivElement | undefined = $state();
  let posX = $state(0);
  let posY = $state(0);
  let openLeft = $state(false);
  // Click toggles the flyout (touch users); hover also opens it via CSS.
  let openSubmenu: string | null = $state(null);
  // Last refused action — rendered as a status row so a no-op is visible.
  let actionError: string | null = $state(null);
  // Link flyout fields (MarkText LinkTools parity: URL + optional title).
  let linkUrl = $state('');
  let linkTitle = $state('');
  // Language picker filter (MarkText CodeBlockLanguageSelector parity).
  let langQuery = $state('');

  interface Row {
    id: string;
    label: string;
    icon?: string;
    badge?: string;
    shortcut?: string;
    active?: boolean;
    danger?: boolean;
  }

  const TURN_INTO_META: Record<BlockTarget, { badge: string; shortcut?: string }> = {
    paragraph: { badge: '¶', shortcut: 'Ctrl+Q 0' },
    h1: { badge: 'H1', shortcut: 'Ctrl+Q 1' },
    h2: { badge: 'H2', shortcut: 'Ctrl+Q 2' },
    h3: { badge: 'H3', shortcut: 'Ctrl+Q 3' },
    h4: { badge: 'H4', shortcut: 'Ctrl+Q 4' },
    h5: { badge: 'H5', shortcut: 'Ctrl+Q 5' },
    h6: { badge: 'H6', shortcut: 'Ctrl+Q 6' },
    quote: { badge: '❝', shortcut: 'Ctrl+Q Q' },
    divider: { badge: '―', shortcut: 'Ctrl+Q H' },
    bullet: { badge: '•', shortcut: 'Ctrl+Q B' },
    ordered: { badge: '1.', shortcut: 'Ctrl+Q O' },
    task: { badge: '☑', shortcut: 'Ctrl+Q T' },
    code: { badge: '</>', shortcut: 'Ctrl+Q C' },
    table: { badge: '⊞', shortcut: 'Ctrl+Q ⇧T' },
    math: { badge: '∑', shortcut: 'Ctrl+Q M' },
    image: { badge: '▣', shortcut: 'Ctrl+Q I' },
    mermaid: { badge: '◈' },
  };

  // Labels reuse the Crepe chrome strings so Turn-Into wording always matches
  // the slash menu (both describe the same upstream block types).
  function turnIntoLabel(target: BlockTarget): string {
    switch (target) {
      case 'paragraph':
        return t('editor.crepe.text');
      case 'h1':
        return t('editor.crepe.h1');
      case 'h2':
        return t('editor.crepe.h2');
      case 'h3':
        return t('editor.crepe.h3');
      case 'h4':
        return t('editor.crepe.h4');
      case 'h5':
        return t('editor.crepe.h5');
      case 'h6':
        return t('editor.crepe.h6');
      case 'quote':
        return t('editor.crepe.quote');
      case 'divider':
        return t('editor.crepe.divider');
      case 'bullet':
        return t('editor.crepe.bulletList');
      case 'ordered':
        return t('editor.crepe.orderedList');
      case 'task':
        return t('editor.crepe.taskList');
      case 'code':
        return t('editor.crepe.codeBlock');
      case 'table':
        return t('editor.crepe.table');
      case 'math':
        return t('editor.crepe.math');
      case 'image':
        return t('editor.crepe.image');
      case 'mermaid':
        return t('editor.blockMenu.mermaid');
    }
  }

  function isActiveTarget(target: BlockTarget): boolean {
    if (target === 'paragraph') return info.kind === 'paragraph';
    if (target === 'quote') return info.kind === 'blockquote';
    if (target === 'bullet') return info.kind === 'bulletList';
    if (target === 'ordered') return info.kind === 'orderedList';
    if (target === 'task') return info.kind === 'taskList';
    if (target === 'divider') return info.kind === 'hr';
    if (target === 'code') return info.kind === 'codeBlock';
    if (target === 'math') return info.kind === 'mathBlock';
    if (target === 'table') return info.kind === 'table';
    if (target === 'image') return info.kind === 'imageBlock';
    if (target === 'mermaid')
      return info.kind === 'codeBlock' && (info.lang ?? '').toLowerCase() === 'mermaid';
    if (info.kind === 'heading' && info.level != null) {
      return target === (`h${info.level}` as BlockTarget);
    }
    return false;
  }

  const turnIntoRows = $derived<Row[]>(
    turnIntoTargets(info).map((target) => ({
      id: `turn:${target}`,
      label: turnIntoLabel(target),
      badge: TURN_INTO_META[target].badge,
      shortcut: TURN_INTO_META[target].shortcut,
      active: isActiveTarget(target),
    })),
  );

  function langLabel(lang: string): string {
    return lang === '' ? t('editor.crepe.text') : lang;
  }

  const langSuggestions = $derived(searchCodeLanguages(langQuery));

  const showLinkRow = $derived(
    info.kind === 'paragraph' ||
      info.kind === 'heading' ||
      info.kind === 'blockquote' ||
      info.kind === 'bulletList' ||
      info.kind === 'orderedList' ||
      info.kind === 'taskList' ||
      info.kind === 'table',
  );

  function applyLink(): void {
    const url = linkUrl.trim();
    if (!url) return;
    const title = linkTitle.trim();
    run('insertLink', () => handle.insertLink(url, title || undefined));
  }

  function run(action: string, fn: () => boolean): void {
    let ok = false;
    try {
      ok = fn() !== false;
    } catch (e) {
      journalWarn('handler.markdown.block_menu.action_threw', {
        action,
        kind: info.kind,
        ...errorFields(e),
      });
    }
    // Keep the menu open on failure so a no-op is never mistaken for success.
    if (ok) {
      journalInfo('handler.markdown.block_menu.action', { action, kind: info.kind });
      onClose();
    } else {
      journalWarn('handler.markdown.block_menu.action_refused', { action, kind: info.kind });
      actionError = action;
    }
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
    openLeft = posX > window.innerWidth - 480;
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (menuEl?.contains(e.target as Node)) return;
    onClose();
  }

  function handleScrollCapture(e: Event) {
    // A scroll inside the menu itself (e.g. wheeling the Turn Into flyout)
    // must not dismiss it; any outer scroll does.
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
    window.addEventListener('scroll', handleScrollCapture, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', handleWindowPointerDown, true);
      window.removeEventListener('keydown', handleWindowKeydown, true);
      window.removeEventListener('scroll', handleScrollCapture, true);
      window.removeEventListener('resize', onClose);
    };
  });

  $effect(() => {
    posX = x;
    posY = y;
    requestAnimationFrame(clampPosition);
  });

  const showTableTools = $derived(info.kind === 'table');
  const showLangTools = $derived(info.kind === 'codeBlock' || info.kind === 'mathBlock');
  const showFenceTools = $derived(info.kind === 'mathBlock' || info.kind === 'htmlBlock');

  // Table dimension picker (MarkText TableChessboard parity).
  const GRID_ROWS = [1, 2, 3, 4, 5, 6];
  const GRID_COLS = [1, 2, 3, 4, 5, 6, 7, 8];
  let pickRows = $state(3);
  let pickCols = $state(3);
  let tableGridOpen = $state(false);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={menuEl}
  class="block-action-menu animate-slide-up-subtle"
  style="left: {posX}px; top: {posY}px;"
  role="menu"
  tabindex="0"
  onkeydown={(e) => {
    if (e.key === 'Escape') onClose();
  }}
>
  {#if turnIntoRows.length > 0}
    <div class="menu-group" class:open={openSubmenu === 'turn'}>
      <button
        type="button"
        class="menu-item has-sub"
        role="menuitem"
        aria-haspopup="true"
        onclick={() => (openSubmenu = openSubmenu === 'turn' ? null : 'turn')}
      >
        <span class="menu-item-badge">⇄</span>
        <span class="menu-item-label">{t('editor.blockMenu.turnInto')}</span>
        <span class="menu-item-spacer"></span>
        <span class="menu-item-chevron">▸</span>
      </button>
      <div class="submenu" class:open-left={openLeft} role="menu">
        {#each turnIntoRows as row (row.id)}
          {#if row.id === 'turn:table'}
            <div class="menu-group" class:open={tableGridOpen}>
              <button
                type="button"
                class="menu-item has-sub"
                class:active={row.active}
                role="menuitem"
                aria-haspopup="true"
                onclick={() => (tableGridOpen = !tableGridOpen)}
              >
                <span class="menu-item-badge">{row.badge}</span>
                <span class="menu-item-label">{row.label}</span>
                <span class="menu-item-spacer"></span>
                <span class="menu-item-chevron">▸</span>
              </button>
              <div class="submenu" class:open-left={openLeft} role="menu">
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                  class="table-grid"
                  role="group"
                  onmouseleave={() => {
                    pickRows = 3;
                    pickCols = 3;
                  }}
                >
                  {#each GRID_ROWS as r (r)}
                    {#each GRID_COLS as c (c)}
                      <button
                        type="button"
                        class="table-cell"
                        class:lit={r <= pickRows && c <= pickCols}
                        role="menuitem"
                        aria-label={`${r} x ${c}`}
                        onmouseenter={() => {
                          pickRows = r;
                          pickCols = c;
                        }}
                        onfocus={() => {
                          pickRows = r;
                          pickCols = c;
                        }}
                        onclick={() => run('insertTable', () => handle.insertTable(r, c))}
                      ></button>
                    {/each}
                  {/each}
                </div>
                <div class="table-size">{pickRows} × {pickCols}</div>
              </div>
            </div>
          {:else}
            <button
              type="button"
              class="menu-item"
              class:active={row.active}
              role="menuitem"
              onclick={() =>
                run('turnInto:' + row.id.slice(5), () =>
                  handle.turnInto(row.id.slice(5) as BlockTarget),
                )}
            >
              <span class="menu-item-badge">{row.badge}</span>
              <span class="menu-item-label">{row.label}</span>
              <span class="menu-item-spacer"></span>
              {#if row.shortcut}
                <span class="menu-item-shortcut">{row.shortcut}</span>
              {/if}
            </button>
          {/if}
        {/each}
      </div>
    </div>
    <div class="menu-divider"></div>
  {/if}

  {#if showTableTools}
    <div class="menu-group" class:open={openSubmenu === 'table'}>
      <button
        type="button"
        class="menu-item has-sub"
        role="menuitem"
        aria-haspopup="true"
        onclick={() => (openSubmenu = openSubmenu === 'table' ? null : 'table')}
      >
        <span class="menu-item-icon"><Codicon name="table" size={14} /></span>
        <span class="menu-item-label">{t('editor.blockMenu.tableSection')}</span>
        <span class="menu-item-spacer"></span>
        <span class="menu-item-chevron">▸</span>
      </button>
      <div class="submenu" class:open-left={openLeft} role="menu">
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('rowAbove', () => handle.insertTableRowAbove())}
        >
          <span class="menu-item-icon"><Codicon name="arrow-up" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.rowAbove')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('rowBelow', () => handle.insertTableRowBelow())}
        >
          <span class="menu-item-icon"><Codicon name="arrow-down" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.rowBelow')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('rowDelete', () => handle.deleteTableRow())}
        >
          <span class="menu-item-icon"><Codicon name="trash" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.removeRow')}</span>
        </button>
        <div class="menu-divider"></div>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('colLeft', () => handle.insertTableColLeft())}
        >
          <span class="menu-item-icon"><Codicon name="arrow-left" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.colLeft')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('colRight', () => handle.insertTableColRight())}
        >
          <span class="menu-item-icon"><Codicon name="arrow-right" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.colRight')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('colDelete', () => handle.deleteTableCol())}
        >
          <span class="menu-item-icon"><Codicon name="trash" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.removeCol')}</span>
        </button>
        <div class="menu-divider"></div>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('alignCol', () => handle.alignTableCol('left'))}
        >
          <span class="menu-item-icon"><Codicon name="table" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.alignLeft')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('alignCol', () => handle.alignTableCol('center'))}
        >
          <span class="menu-item-icon"><Codicon name="table" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.alignCenter')}</span>
        </button>
        <button
          type="button"
          class="menu-item"
          role="menuitem"
          onclick={() => run('alignCol', () => handle.alignTableCol('right'))}
        >
          <span class="menu-item-icon"><Codicon name="table" size={14} /></span>
          <span class="menu-item-label">{t('editor.blockMenu.alignRight')}</span>
        </button>
      </div>
    </div>
  {/if}

  {#if showLangTools}
    <div class="menu-group" class:open={openSubmenu === 'lang'}>
      <button
        type="button"
        class="menu-item has-sub"
        role="menuitem"
        aria-haspopup="true"
        onclick={() => (openSubmenu = openSubmenu === 'lang' ? null : 'lang')}
      >
        <span class="menu-item-icon"><Codicon name="code" size={14} /></span>
        <span class="menu-item-label">{t('editor.blockMenu.language')} · {info.lang || '—'}</span>
        <span class="menu-item-spacer"></span>
        <span class="menu-item-chevron">▸</span>
      </button>
      <div class="submenu" class:open-left={openLeft} role="menu">
        <div class="submenu-filter">
          <input
            class="menu-input"
            type="search"
            spellcheck={false}
            placeholder={t('editor.crepe.searchLanguage')}
            aria-label={t('editor.blockMenu.language')}
            bind:value={langQuery}
            onkeydown={(e) => {
              e.stopPropagation();
            }}
          />
        </div>
        {#each langSuggestions as lang (lang)}
          <button
            type="button"
            class="menu-item"
            class:active={(info.lang ?? '') === lang}
            role="menuitem"
            onclick={() => run('codeLang', () => handle.setCodeBlockLanguage(lang))}
          >
            <span class="menu-item-label">{langLabel(lang)}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if showLinkRow}
    <div class="menu-group" class:open={openSubmenu === 'link'}>
      <button
        type="button"
        class="menu-item has-sub"
        role="menuitem"
        aria-haspopup="true"
        onclick={() => (openSubmenu = openSubmenu === 'link' ? null : 'link')}
      >
        <span class="menu-item-icon"><Codicon name="link" size={14} /></span>
        <span class="menu-item-label">{t('editor.blockMenu.insertLink')}</span>
        <span class="menu-item-spacer"></span>
        <span class="menu-item-chevron">▸</span>
      </button>
      <div class="submenu" class:open-left={openLeft} role="menu">
        <div class="link-form" role="group" aria-label={t('editor.blockMenu.insertLink')}>
          <input
            class="menu-input"
            type="url"
            spellcheck={false}
            placeholder={t('editor.blockMenu.linkPlaceholder')}
            aria-label={t('editor.blockMenu.linkUrl')}
            bind:value={linkUrl}
            onkeydown={(e) => {
              if (e.key === 'Enter') applyLink();
              e.stopPropagation();
            }}
          />
          <input
            class="menu-input"
            type="text"
            spellcheck={false}
            placeholder={t('editor.blockMenu.linkTitlePlaceholder')}
            aria-label={t('editor.blockMenu.linkTitle')}
            bind:value={linkTitle}
            onkeydown={(e) => {
              if (e.key === 'Enter') applyLink();
              e.stopPropagation();
            }}
          />
          <button
            type="button"
            class="menu-item link-apply"
            role="menuitem"
            disabled={!linkUrl.trim()}
            onclick={applyLink}
          >
            <span class="menu-item-label">{t('editor.blockMenu.apply')}</span>
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if showFenceTools}
    <button
      type="button"
      class="menu-item"
      role="menuitem"
      onclick={() => run('fenceEdit', () => handle.editFencedBlock())}
    >
      <span class="menu-item-icon"><Codicon name="edit" size={14} /></span>
      <span class="menu-item-label">{t('editor.blockMenu.editSource')}</span>
    </button>
    <button
      type="button"
      class="menu-item"
      role="menuitem"
      onclick={() => run('fenceDelete', () => handle.removeFencedBlock())}
    >
      <span class="menu-item-icon"><Codicon name="trash" size={14} /></span>
      <span class="menu-item-label">{t('editor.blockMenu.removeBlock')}</span>
    </button>
  {/if}

  <div class="menu-divider"></div>
  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => run('duplicate', () => handle.duplicateBlock())}
  >
    <span class="menu-item-icon"><Codicon name="copy" size={14} /></span>
    <span class="menu-item-label">{t('editor.blockMenu.duplicate')}</span>
    <span class="menu-item-spacer"></span>
    <span class="menu-item-shortcut">Ctrl+Shift+P</span>
  </button>
  <button
    type="button"
    class="menu-item"
    role="menuitem"
    onclick={() => run('insertAfter', () => handle.insertParagraphAfter())}
  >
    <span class="menu-item-icon"><Codicon name="add" size={14} /></span>
    <span class="menu-item-label">{t('editor.blockMenu.newParagraph')}</span>
    <span class="menu-item-spacer"></span>
    <span class="menu-item-shortcut">Ctrl+Shift+N</span>
  </button>
  <button
    type="button"
    class="menu-item danger"
    role="menuitem"
    onclick={() => run('delete', () => handle.deleteBlock())}
  >
    <span class="menu-item-icon"><Codicon name="trash" size={14} /></span>
    <span class="menu-item-label">{t('editor.blockMenu.delete')}</span>
    <span class="menu-item-spacer"></span>
    <span class="menu-item-shortcut">Ctrl+Q, Ctrl+D</span>
  </button>
  {#if actionError}
    <div class="menu-divider"></div>
    <div class="menu-status" role="status">{t('editor.blockMenu.actionFailed')}: {actionError}</div>
  {/if}
</div>

<style>
  .block-action-menu {
    position: fixed;
    z-index: 300;
    border-radius: 12px;
    box-shadow: 0 4px 16px 0 rgba(0, 0, 0, 0.08), 0 1px 4px 0 rgba(0, 0, 0, 0.04);
    padding: 6px;
    min-width: 240px;
    max-width: 340px;
    background: var(--crepe-color-surface, var(--wb-menu-background, var(--color-bg)));
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 35%, transparent);
    user-select: none;
  }

  :global(.dark) .block-action-menu,
  :global([data-theme='dark']) .block-action-menu {
    border-color: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 75%, transparent);
    box-shadow: 0 6px 20px 0 rgba(0, 0, 0, 0.35);
  }

  .menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 6px 10px;
    border: none;
    background: transparent;
    color: var(--crepe-color-on-surface, var(--wb-editor-foreground, var(--color-fg)));
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    text-align: left;
    cursor: pointer;
    border-radius: 8px;
    gap: 8px;
    box-sizing: border-box;
    transition: all 0.15s ease;
  }

  .menu-item:hover {
    background: var(
      --crepe-color-hover,
      var(--wb-list-hover-background, color-mix(in srgb, var(--color-fg, #000) 5%, transparent))
    );
  }

  .menu-item.active {
    font-weight: 600;
  }

  .menu-item.danger .menu-item-label {
    color: #e5534b;
  }

  .menu-item-icon {
    width: 18px;
    height: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.7;
    border-radius: 4px;
  }

  .menu-item-badge {
    width: 18px;
    height: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 700;
    opacity: 0.7;
    font-family: var(--font-mono);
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

  .menu-item-chevron {
    font-size: 11px;
    opacity: 0.5;
  }

  .menu-divider {
    height: 1px;
    margin: 4px 6px;
    background: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 30%, transparent);
  }

  .menu-status {
    padding: 5px 10px;
    font-size: 12px;
    color: #e5534b;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .menu-group {
    position: relative;
  }

  .submenu {
    display: none;
    position: absolute;
    left: 100%;
    top: -6px;
    min-width: 220px;
    max-height: 50vh;
    overflow-y: auto;
    padding: 6px;
    border-radius: 12px;
    background: var(--crepe-color-surface, var(--wb-menu-background, var(--color-bg)));
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 35%, transparent);
    box-shadow: 0 4px 16px 0 rgba(0, 0, 0, 0.08), 0 1px 4px 0 rgba(0, 0, 0, 0.04);
    z-index: 301;
    user-select: none;
  }

  :global(.dark) .submenu,
  :global([data-theme='dark']) .submenu {
    border-color: color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #3c3c3c)) 75%, transparent);
    box-shadow: 0 6px 20px 0 rgba(0, 0, 0, 0.35);
  }

  .submenu.open-left {
    left: auto;
    right: 100%;
  }

  .menu-group:hover > .submenu,
  .menu-group:focus-within > .submenu,
  .menu-group.open > .submenu {
    display: block;
  }

  .submenu-filter {
    padding: 4px 8px 4px;
  }

  .menu-input {
    width: 100%;
    box-sizing: border-box;
    padding: 5px 8px;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 40%, transparent);
    background: transparent;
    color: var(--wb-editor-foreground, var(--color-fg));
  }

  .menu-input:focus {
    outline: 1px solid var(--crepe-color-primary, var(--wb-accent, #4c8dff));
  }

  .link-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 8px;
    min-width: 210px;
  }

  .link-apply:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .table-grid {
    display: grid;
    grid-template-columns: repeat(8, 16px);
    gap: 3px;
    padding: 6px 8px 4px;
  }

  .table-cell {
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1px solid color-mix(in srgb, var(--crepe-color-outline, var(--wb-border, #d0d7de)) 40%, transparent);
    border-radius: 3px;
    background: transparent;
    cursor: pointer;
  }

  .table-cell.lit {
    background: var(--crepe-color-primary, var(--wb-accent, #4c8dff));
    border-color: transparent;
  }

  .table-size {
    padding: 2px 8px 6px;
    font-size: 12px;
    font-family: var(--font-mono);
    text-align: center;
    opacity: 0.65;
  }
</style>