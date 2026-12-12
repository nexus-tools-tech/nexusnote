<script lang="ts">
  import { t, formatDateTime, getLocale } from '@nexus-note/i18n';
  import type { ChatSessionSummary, ChatSearchHit } from '@nexus-note/ipc';
  import Codicon from '../../ui/Codicon.svelte';
  import {
    getWorkspaceHistorySummaries,
    getActiveChatSessionId,
    restoreHistorySession,
    deleteHistorySession,
    renameHistorySession,
    clearWorkspaceHistoryNow,
    searchWorkspaceHistory,
    exportSessionMarkdownById,
    createNewChatSession,
    resolveDefaultChatTarget,
    refreshHistorySummaries,
    loadMoreHistorySummaries,
    hasMoreHistorySummaries,
    isChatHistoryLoading,
    getHistoryWorkspaces,
    refreshHistoryWorkspaces,
    openHistoryWorkspace,
  } from '../../stores/ai-chat.svelte';
  import { getCurrentWorkspace } from '../../stores/file-system.svelte';

  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  let tab = $state<'sessions' | 'workspaces'>('sessions');
  let query = $state('');
  let searchHits = $state<ChatSearchHit[] | null>(null);
  let searching = $state(false);
  let renamingId = $state<string | null>(null);
  let renameValue = $state('');
  let busyId = $state<string | null>(null);
  let confirmClear = $state(false);
  let exportError = $state(false);
  let loadFailed = $state(false);

  async function handleReloadHistory() {
    loadFailed = false;
    try {
      if (tab === 'workspaces') {
        await refreshHistoryWorkspaces();
      } else {
        await refreshHistorySummaries();
      }
    } catch {
      loadFailed = true;
    }
  }

  const summaries = $derived(getWorkspaceHistorySummaries());
  const activeId = $derived(getActiveChatSessionId());
  const loading = $derived(isChatHistoryLoading());
  const hasMore = $derived(hasMoreHistorySummaries());
  const workspaces = $derived(getHistoryWorkspaces());
  const currentPath = $derived(getCurrentWorkspace()?.path ?? null);

  $effect(() => {
    if (open && tab === 'workspaces') void refreshHistoryWorkspaces();
  });

  async function handleSearch(v: string) {
    query = v;
    if (!v.trim()) {
      searchHits = null;
      return;
    }
    searching = true;
    try {
      searchHits = await searchWorkspaceHistory(v.trim());
    } finally {
      searching = false;
    }
  }

  function visibleSummaries(): ChatSessionSummary[] {
    if (searchHits) {
      const ids = new Set(searchHits.map((h) => h.sessionId));
      return summaries.filter((s) => ids.has(s.id));
    }
    return summaries;
  }

  function snippetFor(sessionId: string): string {
    if (!searchHits) return '';
    return searchHits.find((h) => h.sessionId === sessionId)?.snippet ?? '';
  }

  async function handleOpen(id: string) {
    busyId = id;
    try {
      await restoreHistorySession(id);
      onClose();
    } finally {
      busyId = null;
    }
  }

  async function handleDelete(id: string) {
    busyId = id;
    try {
      await deleteHistorySession(id);
      if (searchHits) searchHits = searchHits.filter((h) => h.sessionId !== id);
    } finally {
      busyId = null;
    }
  }

  function startRename(s: ChatSessionSummary) {
    renamingId = s.id;
    renameValue = s.title;
  }

  async function commitRename(id: string) {
    const v = renameValue.trim().slice(0, 60);
    renamingId = null;
    if (!v) return;
    busyId = id;
    try {
      await renameHistorySession(id, v);
    } finally {
      busyId = null;
    }
  }

  async function handleNew() {
    const target = resolveDefaultChatTarget();
    if (target) createNewChatSession(target);
    // 新会话不立即落盘，首条消息时自动保存
    await refreshHistorySummaries();
    onClose();
  }

  async function handleClear() {
    if (!confirmClear) {
      confirmClear = true;
      return;
    }
    confirmClear = false;
    busyId = '__clear__';
    try {
      await clearWorkspaceHistoryNow();
      searchHits = null;
      query = '';
    } finally {
      busyId = null;
    }
  }

  function downloadMarkdown(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function safeFilename(title: string): string {
    const base =
      title
        .trim()
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 40) || 'chat';
    return `${base}.md`;
  }

  async function handleExportSession(id: string, title: string) {
    exportError = false;
    busyId = id;
    try {
      const md = await exportSessionMarkdownById(id);
      if (!md) {
        exportError = true;
        return;
      }
      try {
        downloadMarkdown(safeFilename(title), md);
      } catch {
        await navigator.clipboard.writeText(md);
      }
    } catch {
      exportError = true;
    } finally {
      busyId = null;
    }
  }

  async function handleOpenWorkspace(kind: string, path: string) {
    busyId = path;
    try {
      const ok = await openHistoryWorkspace(kind, path);
      if (ok) onClose();
    } finally {
      busyId = null;
    }
  }

  function fmtTime(iso: string | null | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return formatDateTime(d, getLocale());
    } catch {
      return d.toLocaleString();
    }
  }
</script>

{#if open}
  <button type="button" class="hist-backdrop" onclick={onClose} aria-label={t('common.close')}
  ></button>
  <aside class="hist-drawer" role="dialog" aria-label={t('ai.history.title')}>
    <div class="hist-head">
      <span class="hist-title"><Codicon name="history" size={14} /> {t('ai.history.title')}</span>
      <div class="hist-head-actions">
        <button type="button" class="icon-btn" title={t('ai.history.newChat')} onclick={handleNew}>
          <Codicon name="add" size={14} />
        </button>
        <button type="button" class="icon-btn" title={t('common.close')} onclick={onClose}>
          <Codicon name="close" size={14} />
        </button>
      </div>
    </div>

    <div class="hist-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'sessions'}
        class:active={tab === 'sessions'}
        onclick={() => (tab = 'sessions')}>{t('ai.history.sessionsTab')}</button
      >
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'workspaces'}
        class:active={tab === 'workspaces'}
        onclick={() => {
          tab = 'workspaces';
          void refreshHistoryWorkspaces();
        }}>{t('ai.history.workspacesTab')}</button
      >
    </div>

    {#if loadFailed}
      <div class="hist-error-bar">
        <span>{t('ai.history.loadFailed')}</span>
        <button type="button" class="hist-retry-btn" onclick={handleReloadHistory}>
          {t('ai.history.retry')}
        </button>
      </div>
    {/if}

    {#if tab === 'sessions'}
      <div class="hist-search">
        <Codicon name="search" size={13} />
        <input
          type="text"
          value={query}
          placeholder={t('ai.history.searchPlaceholder')}
          oninput={(e) => handleSearch((e.target as HTMLInputElement).value)}
        />
      </div>

      {#if loading}
        <div class="hist-hint">{t('ai.settings.loading')}</div>
      {:else if visibleSummaries().length === 0}
        <div class="hist-empty">
          <div class="hist-empty-title">{t('ai.history.empty')}</div>
          <div class="hist-empty-hint">{t('ai.history.emptyHint')}</div>
        </div>
      {:else}
        <div class="hist-list">
          {#each visibleSummaries() as s (s.id)}
            <div class="hist-item" class:active={s.id === activeId}>
              <button
                type="button"
                class="hist-main"
                onclick={() => handleOpen(s.id)}
                disabled={busyId === s.id}
                title={s.title}
              >
                <span class="hist-mode" class:agent={s.mode === 'agent'}
                  >{s.mode === 'agent' ? 'Agent' : 'Ask'}</span
                >
                <span class="hist-item-title">
                  {#if renamingId === s.id}
                    <input
                      type="text"
                      value={renameValue}
                      oninput={(e) => (renameValue = (e.target as HTMLInputElement).value)}
                      onclick={(e) => e.stopPropagation()}
                      onkeydown={(e) => {
                        if (e.key === 'Enter') void commitRename(s.id);
                        if (e.key === 'Escape') renamingId = null;
                      }}
                    />
                  {:else}
                    {s.title}
                  {/if}
                </span>
                <span class="hist-meta">
                  {t('ai.history.messageCount').replace('{count}', String(s.messageCount))} · {fmtTime(
                    s.lastChatAt ?? s.updatedAt,
                  )}
                </span>
                {#if snippetFor(s.id)}
                  <span class="hist-snippet">{snippetFor(s.id)}</span>
                {/if}
              </button>
              <div class="hist-item-actions">
                {#if renamingId === s.id}
                  <button
                    type="button"
                    class="icon-btn"
                    title={t('common.close')}
                    onclick={() => commitRename(s.id)}
                  >
                    <Codicon name="check" size={12} />
                  </button>
                {:else}
                  <button
                    type="button"
                    class="icon-btn"
                    title={t('ai.history.rename')}
                    onclick={() => startRename(s)}
                  >
                    <Codicon name="edit" size={12} />
                  </button>
                {/if}
                <button
                  type="button"
                  class="icon-btn"
                  title={t('ai.history.export')}
                  onclick={() => handleExportSession(s.id, s.title)}
                  disabled={busyId === s.id}
                >
                  <Codicon name="export" size={12} />
                </button>
                <button
                  type="button"
                  class="icon-btn danger"
                  title={t('ai.history.delete')}
                  onclick={() => handleDelete(s.id)}
                  disabled={busyId === s.id}
                >
                  <Codicon name="trash" size={12} />
                </button>
              </div>
            </div>
          {/each}
        </div>
        {#if searching}
          <div class="hist-hint">{t('ai.chat.thinking')}…</div>
        {/if}
        {#if hasMore && !searchHits}
          <button type="button" class="load-more" onclick={() => void loadMoreHistorySummaries()}
            >{t('ai.history.loadMore')}</button
          >
        {/if}
      {/if}

      <div class="hist-foot">
        {#if exportError}
          <div class="hist-error">{t('ai.history.exportFailed')}</div>
        {/if}
        <button
          type="button"
          class="foot-btn danger"
          onclick={handleClear}
          disabled={busyId === '__clear__' || summaries.length === 0}
          title={confirmClear
            ? t('ai.history.clearWorkspaceConfirm')
            : t('ai.history.clearWorkspace')}
        >
          <Codicon name="trash" size={13} />
          {confirmClear ? t('ai.history.clearWorkspaceConfirm') : t('ai.history.clearWorkspace')}
        </button>
      </div>
    {:else}
      <div class="hist-list">
        {#if workspaces.length === 0}
          <div class="hist-empty">
            <div class="hist-empty-title">{t('ai.history.noWorkspaces')}</div>
            <div class="hist-empty-hint">{t('ai.history.noWorkspacesHint')}</div>
          </div>
        {:else}
          {#each workspaces as w (w.workspaceKey)}
            <div class="hist-item">
              <button
                type="button"
                class="hist-main"
                onclick={() => handleOpenWorkspace(w.workspaceKind, w.workspacePath)}
                disabled={busyId === w.workspacePath}
                title={w.workspacePath}
              >
                <span class="hist-item-title">
                  {w.workspaceLabel || w.workspacePath}
                  {#if currentPath && currentPath.toLowerCase() === w.workspacePath.toLowerCase()}
                    <span class="current-badge">{t('ai.history.currentBadge')}</span>
                  {/if}
                </span>
                <span class="hist-meta">
                  {t('workspace.historyBadge').replace('{count}', String(w.sessionCount))} · {t(
                    'ai.history.messageCount',
                  ).replace('{count}', String(w.messageCount))} · {fmtTime(w.lastChatAt)}
                </span>
                <span class="hist-path">{w.workspacePath}</span>
              </button>
              <div class="hist-item-actions">
                <button
                  type="button"
                  class="icon-btn"
                  title={t('ai.history.openWorkspace')}
                  onclick={() => handleOpenWorkspace(w.workspaceKind, w.workspacePath)}
                  disabled={busyId === w.workspacePath}
                >
                  <Codicon name="folder-open" size={12} />
                </button>
              </div>
            </div>
          {/each}
        {/if}
      </div>
    {/if}
  </aside>
{/if}

<style>
  .hist-backdrop {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.2);
    border: none;
    z-index: 60;
  }
  .hist-drawer {
    position: absolute;
    top: 38px;
    left: 8px;
    right: 8px;
    max-height: calc(100% - 48px);
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
    border-radius: 8px;
    z-index: 61;
    display: flex;
    flex-direction: column;
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.22), 0 2px 8px rgb(0 0 0 / 0.08);
    overflow: hidden;
  }
  .hist-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    border-bottom: 1px solid var(--wb-border);
    font-size: 13px;
    font-weight: 600;
  }
  .hist-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .hist-head-actions {
    display: flex;
    gap: 4px;
  }
  .hist-tabs {
    display: flex;
    gap: 2px;
    padding: 3px;
    margin: 8px 12px 4px;
    border-radius: 6px;
    background: var(--wb-input-background, var(--wb-list-hover-background));
  }
  .hist-tabs button {
    flex: 1;
    padding: 5px 8px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    opacity: 0.65;
    transition: all 0.15s ease;
  }
  .hist-tabs button:hover:not(.active) {
    opacity: 0.85;
  }
  .hist-tabs button.active {
    opacity: 1;
    font-weight: 600;
    background: var(--wb-editor-background);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.1);
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0.75;
    transition: all 0.12s ease;
  }
  .icon-btn:hover:not(:disabled) {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }
  .icon-btn.danger:hover:not(:disabled) {
    color: #ef4444;
  }
  .hist-search {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 6px 12px;
    padding: 5px 8px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: var(--wb-input-background, transparent);
    transition: border-color 0.15s ease;
  }
  .hist-search:focus-within {
    border-color: var(--wb-focus-border, var(--wb-accent));
  }
  .hist-search input {
    flex: 1;
    border: none;
    outline: none;
    background: transparent;
    color: inherit;
    font-size: 12px;
  }
  .hist-hint {
    padding: 8px 12px;
    font-size: 12px;
    opacity: 0.6;
  }
  .hist-empty {
    padding: 24px 16px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .hist-empty-title {
    font-size: 13px;
    font-weight: 600;
  }
  .hist-empty-hint {
    font-size: 12px;
    opacity: 0.6;
    line-height: 1.5;
    max-width: 260px;
  }
  .hist-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 360px;
  }
  .hist-item {
    display: flex;
    align-items: stretch;
    gap: 4px;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 2px;
    transition: all 0.12s ease;
  }
  .hist-item:hover {
    background: var(--wb-list-hover-background);
  }
  .hist-item.active {
    border-color: color-mix(in srgb, var(--wb-accent) 40%, var(--wb-border));
    background: var(--wb-list-hover-background);
  }
  .hist-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    align-items: flex-start;
    text-align: left;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    padding: 6px 8px;
    border-radius: 5px;
  }
  .hist-main:hover:not(:disabled) {
    background: transparent;
  }
  .hist-mode {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--wb-border);
    opacity: 0.8;
  }
  .hist-mode.agent {
    background: var(--wb-accent);
    color: #fff;
    opacity: 1;
  }
  .hist-item-title {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .hist-item-title input {
    width: 100%;
    font-size: 12.5px;
    padding: 2px 4px;
  }
  .hist-meta {
    font-size: 11px;
    opacity: 0.55;
  }
  .hist-snippet {
    font-size: 11px;
    opacity: 0.7;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .hist-path {
    font-size: 10.5px;
    opacity: 0.5;
    font-family: var(--font-mono);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .current-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 0 6px;
    margin-left: 6px;
    border-radius: 8px;
    background: var(--wb-accent);
    color: #fff;
  }
  .hist-item-actions {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
  }
  .load-more {
    margin: 4px 12px;
    padding: 6px 8px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .load-more:hover {
    background: var(--wb-list-hover-background);
  }
  .hist-foot {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 12px 10px;
    border-top: 1px solid var(--wb-border);
    margin-top: auto;
  }
  .hist-error {
    font-size: 12px;
    color: #ef4444;
  }
  .foot-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    justify-content: center;
    padding: 6px 10px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .foot-btn:hover:not(:disabled) {
    background: var(--wb-list-hover-background);
  }
  .foot-btn.danger {
    color: #ef4444;
    border-color: color-mix(in srgb, #ef4444 28%, var(--wb-border));
  }
  .foot-btn.danger:hover:not(:disabled) {
    background: color-mix(in srgb, #ef4444 8%, transparent);
    border-color: #ef4444;
  }
  .foot-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
