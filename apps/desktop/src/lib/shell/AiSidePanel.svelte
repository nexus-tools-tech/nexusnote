<script lang="ts">
  import Panel from '../ui/Panel.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Codicon from '../ui/Codicon.svelte';
  import AiChatView from '../components/ai/AiChatView.svelte';
  import { closeAiPanel } from '../stores/ai-panel.svelte';
  import { openPreferencesToAi } from '../stores/ui.svelte';
  import {
    getChatSessions,
    getActiveChatSessionId,
    getActiveChatTarget,
    getChatTargetPath,
    switchChatSession,
    closeChatSession,
    createNewChatSession,
    getSessionTabLabel,
    getAgentRole,
  } from '../stores/ai-chat.svelte';
  import { getCurrentWorkspace } from '../stores/file-system.svelte';
  import { t } from '@nexus-note/i18n';

  function handleOpenSettings() {
    openPreferencesToAi();
  }

  function handleClose() {
    closeAiPanel();
  }

  // 单工作区：+ 号恒为当前工作区强制新建会话（同一工作区可多会话并存于历史）
  function handleNewTab() {
    if (!getCurrentWorkspace()) return;
    createNewChatSession();
  }

  const sessions = $derived(getChatSessions());
  const activeSessionId = $derived(getActiveChatSessionId());
  const activeTarget = $derived(getActiveChatTarget());
  const targetPath = $derived(getChatTargetPath(activeTarget));
  const agentRole = $derived(getAgentRole());
  const hasWorkspace = $derived(!!getCurrentWorkspace());

  const roleLabel = $derived(
    agentRole
      ? agentRole === 'editor'
        ? t('ai.role.editor')
        : agentRole === 'analyst'
          ? t('ai.role.analyst')
          : t('ai.role.planner')
      : null,
  );
</script>

<Panel
  width="420px"
  minWidth="320px"
  maxWidth="720px"
  resize="left"
  storageKey="nexusnote-panel-ai"
>
  <div class="ai-panel">
    <header class="panel-header">
      <div class="tab-strip">
        {#each sessions as session (session.id)}
          <div
            class="tab"
            class:active={session.id === activeSessionId}
            role="tab"
            tabindex="0"
            onclick={() => switchChatSession(session.id)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                switchChatSession(session.id);
              }
            }}
            title={getSessionTabLabel(session)}
          >
            <Codicon
              name={session.target.type === 'workspace' ? 'folder' : 'comment-discussion'}
              size={14}
            />
            <span class="tab-label">{getSessionTabLabel(session)}</span>
            <button
              type="button"
              class="tab-close"
              onclick={(e) => {
                e.stopPropagation();
                closeChatSession(session.id);
              }}
              aria-label={t('ai.chat.closeTab')}
            >
              <Codicon name="close" size={10} />
            </button>
          </div>
        {/each}
      </div>
      <div class="header-actions">
        <IconButton name="add" label={t('ai.chat.newTab')} onclick={handleNewTab} />
        <IconButton name="close" label={t('ai.panel.close')} onclick={handleClose} />
      </div>
    </header>
    {#if targetPath}
      <div class="target-path-bar" title={targetPath}>
        <Codicon name={activeTarget?.type === 'workspace' ? 'folder' : 'file'} size={12} />
        <span class="target-path">{targetPath}</span>
        {#if roleLabel}
          <span class="role-badge">{roleLabel}</span>
        {/if}
      </div>
    {:else if !hasWorkspace}
      <div class="target-path-bar no-workspace">
        <Codicon name="folder-open" size={12} />
        <span class="target-path">{t('ai.chat.noWorkspaceHint')}</span>
      </div>
    {/if}
    <div class="panel-body">
      <AiChatView onOpenSettings={handleOpenSettings} />
    </div>
  </div>
</Panel>

<style>
  .ai-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    background: var(--wb-panel-background, #252526);
    color: var(--wb-editor-foreground, #cccccc);
    font-family: var(--font-latin);
    font-size: 13px;
  }

  .panel-header {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    padding: 0 4px 0 0;
    flex-shrink: 0;
    border-bottom: 1px solid var(--wb-panel-border, var(--wb-border));
    min-height: 35px;
    background: var(--wb-panel-background, #252526);
  }

  .tab-strip {
    display: flex;
    align-items: stretch;
    min-width: 0;
    flex: 1;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 12px;
    min-height: 36px;
    border: none;
    border-right: 1px solid var(--wb-panel-border, var(--wb-border));
    max-width: 200px;
    background: var(--wb-panel-background, #252526);
    color: var(--wb-tab-inactive-foreground, #969696);
    cursor: pointer;
    flex-shrink: 0;
  }

  .tab:hover {
    background: var(--wb-list-hover-background);
  }

  .tab.active {
    background: var(--wb-editor-background, #1e1e1e);
    color: var(--wb-editor-foreground, #cccccc);
    box-shadow: inset 0 2px 0 0 var(--wb-accent, #007acc);
  }

  .tab-label {
    font-size: 13px;
    font-weight: 400;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }

  .tab-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0;
    flex-shrink: 0;
  }

  .tab:hover .tab-close,
  .tab.active .tab-close {
    opacity: 0.55;
  }

  .tab-close:hover {
    opacity: 1 !important;
    background: color-mix(in srgb, var(--wb-border) 60%, transparent);
  }

  .header-actions {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    border-left: 1px solid var(--wb-panel-border, var(--wb-border));
    padding-left: 2px;
  }

  .target-path-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--wb-panel-border, var(--wb-border));
    background: color-mix(in srgb, var(--wb-accent) 6%, var(--wb-panel-background));
    color: var(--wb-sidebar-foreground);
    font-size: 11px;
    line-height: 1.35;
    min-width: 0;
  }

  .target-path-bar.no-workspace {
    background: transparent;
    opacity: 0.7;
  }

  .target-path {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    opacity: 0.88;
  }

  .role-badge {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 600;
    background: color-mix(in srgb, var(--wb-accent) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 35%, var(--wb-border));
    color: var(--wb-editor-foreground);
  }

  .panel-body {
    flex: 1;
    overflow: hidden;
    min-height: 0;
  }
</style>
