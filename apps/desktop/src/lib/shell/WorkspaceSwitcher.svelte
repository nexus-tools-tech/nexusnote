<script lang="ts">
  /**
   * WorkspaceSwitcher — 单工作区的唯一切换器（紧邻顶部菜单右侧，绿色按钮）。
   * 当前工作区 + 历史（MRU）下拉；任何切换都走 openWorkspace 脏守卫。
   * 打开/关闭工作区走「文件」菜单命令，本下拉只做展示与切换。
   */
  import { onMount } from 'svelte';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import {
    getCurrentWorkspace,
    getRecentWorkspaces,
    switchToRecent,
    removeRecentWorkspace,
    clearRecentWorkspaces,
    workspaceKeyFor,
  } from '../stores/file-system.svelte';
  import { getLogger, errorFields } from '@nexus-note/logger';
  import { invoke } from '@nexus-note/ipc';

  const log = getLogger('WorkspaceSwitcher');

  let open = $state(false);
  let busy = $state(false);
  let historyCounts = $state<Record<string, number>>({});

  async function refreshHistoryBadges(paths: { kind: string; path: string }[]) {
    const entries = paths.slice(0, 10);
    const next: Record<string, number> = {};
    await Promise.all(
      entries.map(async (r) => {
        try {
          const wsKey = workspaceKeyFor(r.kind as 'folder' | 'file', r.path);
          const stats = await invoke<{ sessionCount: number }>('chat_workspace_stats', {
            workspaceKey: wsKey,
          });
          if (stats.sessionCount > 0) next[r.path] = stats.sessionCount;
        } catch {
          /* history DB unavailable — badge hidden */
        }
      }),
    );
    historyCounts = next;
  }

  $effect(() => {
    const rec = getRecentWorkspaces();
    const cur = getCurrentWorkspace();
    const all = [...rec];
    if (cur) all.unshift({ kind: cur.kind, path: cur.path, label: cur.label, lastOpened: 0 });
    void refreshHistoryBadges(all);
  });

  const current = $derived(getCurrentWorkspace());
  const recent = $derived(getRecentWorkspaces());
  const currentPath = $derived(current?.path ?? null);
  const history = $derived(
    recent.filter((r) => (currentPath ? r.path.toLowerCase() !== currentPath.toLowerCase() : true)),
  );

  function toggle() {
    if (busy) return;
    open = !open;
  }

  function close() {
    open = false;
  }

  async function handleSwitch(path: string) {
    if (busy) return;
    busy = true;
    try {
      await switchToRecent(path);
      close();
    } catch (e) {
      log.warn('Switch workspace failed', { path, ...errorFields(e) });
    } finally {
      busy = false;
    }
  }

  function handleRemove(path: string, e: MouseEvent) {
    e.stopPropagation();
    removeRecentWorkspace(path);
  }

  function handleClear(e: MouseEvent) {
    e.stopPropagation();
    clearRecentWorkspaces();
  }

  onMount(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

<div class="ws-switcher">
  <button
    type="button"
    class="ws-current"
    class:empty={!current}
    onclick={toggle}
    title={current?.path ?? t('workspace.empty')}
    aria-haspopup="listbox"
    aria-expanded={open}
    disabled={busy}
  >
    <Codicon
      name={current ? (current.kind === 'folder' ? 'folder' : 'file') : 'folder-open'}
      size={14}
    />
    <span class="ws-label">{current ? current.label : t('workspace.empty')}</span>
    <Codicon name="chevron-down" size={12} />
  </button>

  {#if open}
    <button type="button" class="ws-backdrop" onclick={close} aria-label={t('common.close')}
    ></button>
    <div class="ws-dropdown" role="listbox">
      {#if current}
        <div class="ws-section">{t('workspace.current')}</div>
        <div class="ws-item is-current" role="option" aria-selected="true" title={current.path}>
          <Codicon name={current.kind === 'folder' ? 'folder' : 'file'} size={14} />
          <span class="ws-item-label">{current.label}</span>
          {#if historyCounts[current.path]}
            <span class="ws-history-badge" title={t('ai.history.title')}>
              {t('workspace.historyBadge').replace('{count}', String(historyCounts[current.path]))}
            </span>
          {/if}
          <span class="ws-check">✓</span>
        </div>
      {/if}

      {#if history.length > 0}
        <div class="ws-section">{t('workspace.recent')}</div>
        {#each history as r (r.path)}
          <button
            type="button"
            class="ws-item"
            onclick={() => handleSwitch(r.path)}
            title={r.path}
            disabled={busy}
          >
            <Codicon name={r.kind === 'folder' ? 'folder' : 'file'} size={14} />
            <span class="ws-item-label">{r.label}</span>
            {#if historyCounts[r.path]}
              <span class="ws-history-badge" title={t('ai.history.title')}>
                {t('workspace.historyBadge').replace('{count}', String(historyCounts[r.path]))}
              </span>
            {/if}
            <span
              class="ws-item-remove"
              role="button"
              tabindex="0"
              title={t('workspace.removeRecent')}
              onclick={(e) => handleRemove(r.path, e)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  removeRecentWorkspace(r.path);
                }
              }}
            >
              <Codicon name="close" size={10} />
            </span>
          </button>
        {/each}
        <button type="button" class="ws-clear" onclick={handleClear}>
          {t('workspace.clearRecent')}
        </button>
      {:else if !current}
        <div class="ws-empty-hint">{t('workspace.noRecent')}</div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .ws-switcher {
    position: relative;
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-left: 12px;
  }

  /* 依据主题使用强调色（Light主题为蓝色）+ 白字 */
  .ws-current {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 260px;
    height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: 6px;
    background: var(--wb-accent);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    box-shadow: 0 0 0 1px rgb(255 255 255 / 0.15) inset;
  }

  .ws-current:hover:not(:disabled) {
    background: var(--wb-accent-hover);
  }

  .ws-current.empty {
    background: transparent;
    color: var(--wb-titlebar-foreground);
    border: 1px dashed var(--wb-border);
    font-weight: 500;
    box-shadow: none;
  }

  .ws-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 160px;
  }

  .ws-backdrop {
    position: fixed;
    inset: 0;
    background: transparent;
    border: none;
    cursor: default;
    z-index: 98;
  }

  .ws-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    /* 切换器在标题栏左侧，下拉向右展开，避免向左溢出窗口 */
    left: 0;
    right: auto;
    width: 380px;
    max-width: calc(100vw - 32px);
    max-height: 420px;
    overflow-y: auto;
    /* 行内只显示项目名称（完整路径走 title 悬停提示），永不出现横向滚动条 */
    overflow-x: hidden;
    /* 与菜单下拉同源：深浅主题自动适配 */
    background: var(--wb-menu-background, var(--wb-editor-background));
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    box-shadow: 0 4px 20px rgb(0 0 0 / 0.14);
    padding: 4px;
    z-index: 99;
  }

  .ws-section {
    padding: 6px 8px 2px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    opacity: 0.55;
  }

  .ws-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 8px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
  }

  button.ws-item:hover:not(:disabled) {
    background: var(--wb-list-hover-background);
  }

  .ws-item.is-current {
    cursor: default;
    background: var(--wb-list-active-selection-background, var(--wb-list-hover-background));
  }

  /* 固定大小行：只显示项目名称，超长省略；完整路径由行 title 悬停提示 */
  .ws-item-label {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ws-check {
    color: #16a34a;
    font-weight: 800;
  }

  .ws-history-badge {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 7px;
    border-radius: 8px;
    background: #16a34a;
    color: #fff;
    white-space: nowrap;
  }

  .ws-item-remove {
    display: inline-flex;
    padding: 2px;
    border-radius: 3px;
    opacity: 0;
  }

  .ws-item:hover .ws-item-remove {
    opacity: 0.6;
  }

  .ws-item-remove:hover {
    opacity: 1 !important;
    background: var(--wb-list-hover-background);
  }

  .ws-clear {
    width: 100%;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 11px;
    opacity: 0.55;
    cursor: pointer;
    padding: 4px;
  }

  .ws-clear:hover {
    opacity: 1;
    text-decoration: underline;
  }

  .ws-empty-hint {
    padding: 10px 8px;
    font-size: 12px;
    opacity: 0.6;
  }
</style>
