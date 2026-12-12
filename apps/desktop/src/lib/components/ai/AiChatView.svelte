<script lang="ts">
  import { onMount } from 'svelte';
  import {
    getChatMessages,
    getChatStatus,
    getChatError,
    getChatErrorCode,
    getActiveChatSessionId,
    getActiveChatTarget,
    createChatSession,
    createNewChatSession,
    clearChat,
    stopChat,
    sendChatMessage,
    analyzeCurrentDocument,
    getChatSelectableModels,
    getSelectedChatModelId,
    selectChatModel,
    getComposerFocusNonce,
    getComposerPendingSelection,
    getPendingPermission,
    replyChatPermission,
    getPendingEdit,
    applyEditProposal,
    rejectEditProposal,
    hasAgentWrites,
    revertAgentChanges,
    redoAgentChanges,
    canRedoAgentChanges,
    revertAfterMessage,
    hasRevertableWritesAfterMessage,
    getPendingPatches,
    dismissAllPatches,
    getPendingPlan,
    dismissPlan,
    getTruncationMessage,
    getWorkspaceHistorySummaries,
    ensureHistoryForCurrentWorkspace,
  } from '../../stores/ai-chat.svelte';
  import ChatHistoryDrawer from './ChatHistoryDrawer.svelte';
  import { getAvailableModels, initAiStore } from '../../stores/ai.svelte';
  import { getPath } from '../../stores/doc-model.svelte';
  import { getCurrentWorkspace } from '../../stores/file-system.svelte';
  import { t } from '@nexus-note/i18n';
  import AiComposer from './AiComposer.svelte';
  import AiPermissionDialog from './AiPermissionDialog.svelte';
  import AiDiffPreview from './AiDiffPreview.svelte';
  import AiInlineToolActivity from './AiInlineToolActivity.svelte';
  import AiRunningIndicator from './AiRunningIndicator.svelte';
  import AiAgentSummaryBar from './AiAgentSummaryBar.svelte';
  import AiTruncationBanner from './AiTruncationBanner.svelte';
  import Codicon from '../../ui/Codicon.svelte';
  import { renderChatMarkdown, renderPlainText } from '../../ai/render-markdown';
  import { formatChatContextLabel } from '../../ai/composer-context';
  import { stripMarkdownCodeFences } from '@nexus-note/nexus-utils';
  import { dedupePatches, openAgentReview } from '../../stores/agent-review.svelte';
  import hostExtension from '@nexus-note/host-extension';
  import { showUserError } from '../../stores/ui.svelte';

  interface Props {
    onOpenSettings?: () => void;
  }

  let { onOpenSettings }: Props = $props();

  onMount(() => {
    void initAiStore();
  });

  let scrollEl: HTMLDivElement | undefined = $state();
  let copiedMessageId: string | null = $state(null);
  let copyResetTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyMessageText(messageId: string, text: string) {
    const trimmed = stripMarkdownCodeFences(text).trim();
    if (!trimmed) return;
    try {
      await navigator.clipboard.writeText(trimmed);
      copiedMessageId = messageId;
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        if (copiedMessageId === messageId) copiedMessageId = null;
      }, 1500);
    } catch {
      // Clipboard may be unavailable in some WebView contexts.
    }
  }

  const messages = $derived(getChatMessages());
  const chatStatus = $derived(getChatStatus());
  const chatError = $derived(getChatError());
  const chatErrorCode = $derived(getChatErrorCode());

  const isLoginAction = $derived.by(() => {
    if (
      chatErrorCode === 'INSUFFICIENT_CREDITS' ||
      chatErrorCode === 'LOGIN_REQUIRED_FOR_LLM' ||
      chatErrorCode === 'ANONYMOUS_DAYS_EXHAUSTED' ||
      chatErrorCode === 'ANONYMOUS_DAILY_QUOTA_EXHAUSTED' ||
      chatErrorCode === 'FREE_DAILY_QUOTA_EXHAUSTED' ||
      chatErrorCode === 'REGISTERED_FREE_DAYS_EXHAUSTED' ||
      chatErrorCode === 'SUBSCRIPTION_REQUIRED' ||
      chatErrorCode === 'AUTHENTICATION_REQUIRED'
    ) {
      return true;
    }
    if (!chatError) return false;
    return (
      chatError === t('error.ai.insufficientCredits') ||
      chatError === t('error.ai.loginRequiredForLlm') ||
      chatError === t('error.ai.anonymousDailyQuotaExhausted') ||
      chatError === t('error.ai.anonymousDaysExhausted') ||
      chatError === t('error.ai.freeDailyQuotaExhausted') ||
      chatError === t('error.ai.registeredFreeDaysExhausted') ||
      chatError === t('error.ai.subscriptionRequired') ||
      chatError === t('error.ai.authenticationRequired')
    );
  });

  async function handleLogin() {
    try {
      await hostExtension.login();
    } catch (err) {
      showUserError(err);
    }
  }
  const selectableModels = $derived(getChatSelectableModels());
  const selectedModelId = $derived(getSelectedChatModelId());
  const hasProviders = $derived(getAvailableModels());
  const isStreaming = $derived(chatStatus === 'streaming');
  const hasOpenDocument = $derived(!!getPath());
  const activeSessionId = $derived(getActiveChatSessionId());
  const hasWorkspace = $derived(!!getCurrentWorkspace());
  const composerPlaceholder = $derived(
    !hasProviders
      ? t('ai.composer.disabledPlaceholder')
      : !activeSessionId
        ? t('ai.composer.noSessionPlaceholder')
        : t('ai.composer.placeholder'),
  );
  const activeTarget = $derived(getActiveChatTarget());
  const pendingPermission = $derived(getPendingPermission());
  const pendingEdit = $derived(getPendingEdit());
  const pendingPatches = $derived(getPendingPatches());
  const reviewFiles = $derived(dedupePatches(pendingPatches));
  const canRedo = $derived(canRedoAgentChanges());
  const showChangeSummary = $derived(
    !isStreaming && ((reviewFiles.length > 0 && hasAgentWrites()) || canRedo),
  );
  const pendingPlan = $derived(getPendingPlan());
  const truncationMessage = $derived(getTruncationMessage());

  const suggestions = $derived([
    t('ai.suggestion.polish'),
    t('ai.suggestion.grammar'),
    t('ai.suggestion.outline'),
    t('ai.suggestion.markdown'),
  ]);

  $effect(() => {
    messages;
    if (scrollEl) {
      requestAnimationFrame(() => {
        scrollEl!.scrollTop = scrollEl!.scrollHeight;
      });
    }
  });

  let historyOpen = $state(false);
  const historyCount = $derived(getWorkspaceHistorySummaries().length);

  // 单工作区：先尝试恢复历史，再保证有一个可直接对话的会话。
  $effect(() => {
    if (hasWorkspace && !activeSessionId) {
      void (async () => {
        await ensureHistoryForCurrentWorkspace();
        if (!getActiveChatSessionId()) createChatSession();
      })();
    }
  });

  function handleSend(text: string) {
    void sendChatMessage(text);
  }

  function handleStop() {
    stopChat();
  }

  function handleClear() {
    clearChat();
  }

  function handleModelChange(modelId: string) {
    selectChatModel(modelId);
  }

  function handleAnalyzeDocument() {
    void analyzeCurrentDocument();
  }

  function isActiveStreamingReply(index: number): boolean {
    return isStreaming && index === messages.length - 1 && messages[index]?.role === 'assistant';
  }

  function hasRunningToolSteps(msg: (typeof messages)[number]): boolean {
    return (msg.toolSteps ?? []).some((s) => s.status === 'running');
  }

  function streamingLabel(msg: (typeof messages)[number]): string {
    return hasRunningToolSteps(msg) ? t('ai.chat.executing') : t('ai.chat.thinkingProgress');
  }

  async function handleUndoChanges(): Promise<void> {
    await revertAgentChanges();
  }

  async function handleRedoChanges(): Promise<void> {
    await redoAgentChanges();
  }

  async function handleRevertAfterMessage(messageId: string): Promise<void> {
    await revertAfterMessage(messageId);
  }

  function handleReviewChanges(): void {
    openAgentReview(pendingPatches);
  }
</script>

<div class="chat-view">
  <div class="chat-toolbar">
    <span class="chat-toolbar-label">
      {#if activeTarget}{activeTarget.label}{/if}
    </span>
    <span class="chat-toolbar-spacer"></span>
    {#if historyCount > 0}
      <span class="history-count" title={t('ai.history.title')}>{historyCount}</span>
    {/if}
    <button
      type="button"
      class="toolbar-btn"
      title={t('ai.history.openHistory')}
      aria-label={t('ai.history.openHistory')}
      onclick={() => (historyOpen = true)}
      disabled={!hasWorkspace}
    >
      <Codicon name="history" size={14} />
      <span>{t('ai.history.openHistory')}</span>
    </button>
    <button
      type="button"
      class="toolbar-btn"
      title={t('ai.history.newChat')}
      aria-label={t('ai.history.newChat')}
      onclick={() => createNewChatSession()}
      disabled={!hasWorkspace}
    >
      <Codicon name="add" size={14} />
    </button>
  </div>
  <ChatHistoryDrawer open={historyOpen} onClose={() => (historyOpen = false)} />
  <AiTruncationBanner message={truncationMessage ?? ''} />
  <AiPermissionDialog request={pendingPermission} onReply={replyChatPermission} />
  {#if pendingPlan}
    <div class="plan-panel">
      <div class="plan-header">
        <span>{t('ai.chat.agentPlan')}</span>
        <button type="button" onclick={dismissPlan}>{t('ai.chat.close')}</button>
      </div>
      <div class="plan-body">{@html renderChatMarkdown(pendingPlan)}</div>
    </div>
  {/if}
  {#if pendingEdit}
    <div class="edit-proposal">
      <div class="edit-header">{t('ai.chat.selectionPreview')}</div>
      <AiDiffPreview before={pendingEdit.original} after={pendingEdit.proposed} />
      <div class="edit-actions">
        <button type="button" onclick={rejectEditProposal}>{t('ai.chat.reject')}</button>
        <button type="button" class="primary" onclick={() => void applyEditProposal()}
          >{t('ai.chat.apply')}</button
        >
      </div>
    </div>
  {/if}
  <div class="messages" bind:this={scrollEl}>
    {#if !hasProviders}
      <div class="empty-state">
        <p class="empty-title">{t('ai.chat.noProvidersTitle')}</p>
        <p class="empty-desc">{t('ai.chat.noProvidersDesc')}</p>
        {#if onOpenSettings}
          <button type="button" class="cta-btn" onclick={onOpenSettings}
            >{t('ai.chat.openSettings')}</button
          >
        {/if}
        {#if hostExtension.AiEmptyKeyHintComponent}
          {@const AiEmptyKeyHint = hostExtension.AiEmptyKeyHintComponent}
          <AiEmptyKeyHint />
        {/if}
      </div>
    {:else if !activeSessionId}
      <div class="empty-state">
        <p class="empty-title">{t('ai.chat.noSessionTitle')}</p>
        <p class="empty-desc">{t('ai.chat.noWorkspaceDesc')}</p>
      </div>
    {:else if messages.length === 0}
      <div class="empty-state">
        {#if activeTarget}
          <p class="target-badge">
            <Codicon name={activeTarget.type === 'workspace' ? 'folder' : 'file'} size={12} />
            {activeTarget.label}
          </p>
        {/if}
        <p class="empty-title">{t('ai.chat.emptyTitle')}</p>
        <p class="empty-desc">{t('ai.chat.emptyDesc')}</p>
        <div class="suggestions">
          {#if hasOpenDocument}
            <button
              type="button"
              class="suggestion-chip analyze-chip"
              onclick={handleAnalyzeDocument}
            >
              {t('ai.chat.analyzeDocument')}
            </button>
          {/if}
          {#each suggestions as s}
            <button type="button" class="suggestion-chip" onclick={() => handleSend(s)}>{s}</button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="turn-list">
        {#each messages as msg, index (msg.id)}
          {#if msg.role === 'user'}
            <div class="turn user-turn">
              {#if msg.docContext || msg.attachedContexts?.length || msg.content}
                <div class="user-bubble">
                  {#if msg.docContext}
                    <div class="user-context" title={msg.docContext.fileName}>
                      <span class="context-label">{formatChatContextLabel(msg.docContext)}</span>
                    </div>
                  {/if}
                  {#if msg.attachedContexts && msg.attachedContexts.length > 0}
                    <div class="user-attachments">
                      {#each msg.attachedContexts as ctx (ctx.id)}
                        <span class="attachment-chip" title={ctx.relativePath || ctx.path}>
                          <Codicon name={ctx.type === 'folder' ? 'folder' : 'file'} size={11} />
                          <span class="attachment-name">{ctx.name}</span>
                        </span>
                      {/each}
                    </div>
                  {/if}
                  {#if msg.content}
                    <div class="user-content-row" class:with-context={!!msg.docContext}>
                      <div class="user-query">
                        {@html renderPlainText(msg.content)}
                      </div>
                      <div class="user-actions">
                        {#if hasRevertableWritesAfterMessage(msg.id)}
                          <button
                            type="button"
                            class="footer-btn revert-btn"
                            title={t('ai.chat.revertAfterMessage')}
                            aria-label={t('ai.chat.revertAfterMessage')}
                            onclick={() => void handleRevertAfterMessage(msg.id)}
                          >
                            <Codicon name="undo" size={12} />
                          </button>
                        {/if}
                        <button
                          type="button"
                          class="footer-btn copy-btn"
                          title={copiedMessageId === msg.id
                            ? t('ai.chat.copied')
                            : t('ai.chat.copyMessage')}
                          aria-label={copiedMessageId === msg.id
                            ? t('ai.chat.copied')
                            : t('ai.chat.copyMessage')}
                          onclick={() => copyMessageText(msg.id, msg.content)}
                        >
                          <Codicon name={copiedMessageId === msg.id ? 'check' : 'copy'} size={12} />
                        </button>
                      </div>
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          {:else}
            <div class="turn assistant-turn">
              {#if msg.blocks && msg.blocks.length > 0}
                {#each msg.blocks as block, blockIndex (`${msg.id}-${blockIndex}`)}
                  {#if block.type === 'text' && block.content}
                    <div class="assistant-block">
                      <div class="cursor-md assistant-body">
                        {@html renderChatMarkdown(block.content)}
                      </div>
                    </div>
                  {:else if block.type === 'tools' && block.steps.length > 0}
                    <AiInlineToolActivity steps={block.steps} />
                  {/if}
                {/each}
              {:else}
                {#if msg.content}
                  <div class="assistant-block">
                    <div class="cursor-md assistant-body">
                      {@html renderChatMarkdown(msg.content)}
                    </div>
                  </div>
                {/if}
                {#if msg.toolSteps && msg.toolSteps.length > 0}
                  <AiInlineToolActivity steps={msg.toolSteps} />
                {/if}
              {/if}

              {#if isActiveStreamingReply(index)}
                <AiRunningIndicator label={streamingLabel(msg)} />
              {:else if msg.content}
                <div class="assistant-block">
                  <div class="message-footer">
                    <button
                      type="button"
                      class="copy-btn"
                      title={copiedMessageId === msg.id
                        ? t('ai.chat.copied')
                        : t('ai.chat.copyMessage')}
                      aria-label={copiedMessageId === msg.id
                        ? t('ai.chat.copied')
                        : t('ai.chat.copyMessage')}
                      onclick={() => copyMessageText(msg.id, msg.content)}
                    >
                      <Codicon name={copiedMessageId === msg.id ? 'check' : 'copy'} size={12} />
                      <span
                        >{copiedMessageId === msg.id
                          ? t('ai.chat.copied')
                          : t('ai.chat.copyMessage')}</span
                      >
                    </button>
                  </div>
                </div>
              {:else if isStreaming && (!msg.toolSteps || msg.toolSteps.length === 0) && (!msg.blocks || msg.blocks.length === 0)}
                <div class="thinking" aria-label={t('ai.chat.thinking')}>
                  <span class="thinking-dot"></span>
                  <span class="thinking-dot"></span>
                  <span class="thinking-dot"></span>
                </div>
              {/if}
            </div>
          {/if}
        {/each}
      </div>
    {/if}

    {#if chatError}
      <div class="error-banner">
        <span class="error-text">{chatError}</span>
        {#if isLoginAction}
          <button type="button" class="error-link" onclick={() => void handleLogin()}
            >{t('ai.chat.login')}</button
          >
        {:else if onOpenSettings}
          <button type="button" class="error-link" onclick={onOpenSettings}
            >{t('ai.chat.goSettings')}</button
          >
        {/if}
      </div>
    {/if}
  </div>

  <AiAgentSummaryBar
    visible={showChangeSummary}
    files={reviewFiles}
    {canRedo}
    onUndo={() => void handleUndoChanges()}
    onRedo={() => void handleRedoChanges()}
    onReview={handleReviewChanges}
  />

  <AiComposer
    disabled={!hasProviders}
    placeholder={composerPlaceholder}
    streaming={isStreaming}
    models={selectableModels}
    {selectedModelId}
    showClear={messages.length > 0 || !!getComposerPendingSelection()}
    focusNonce={getComposerFocusNonce()}
    onSend={handleSend}
    onStop={handleStop}
    onClear={handleClear}
    onModelChange={handleModelChange}
    {onOpenSettings}
  />
</div>

<style>
  .chat-view {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    background: var(--wb-editor-background, #1e1e1e);
    font-family: var(--font-latin);
  }

  .chat-toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--wb-border);
    font-size: 12px;
  }
  .chat-toolbar-label {
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.8;
    min-width: 0;
    flex-shrink: 1;
  }
  .chat-toolbar-spacer {
    flex: 1;
    min-width: 0;
  }
  .history-count {
    min-width: 20px;
    height: 18px;
    padding: 0 6px;
    border-radius: 9px;
    background: var(--wb-border);
    font-size: 11px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .toolbar-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border: 1px solid var(--wb-border);
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .toolbar-btn span {
    white-space: nowrap;
  }
  .toolbar-btn:hover:not(:disabled) {
    background: var(--wb-list-hover-background);
  }

  .plan-panel {
    margin: 8px 12px;
    padding: 8px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 6px;
  }

  .plan-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 6px;
  }

  .plan-header button {
    padding: 2px 8px;
    font-size: 11px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 4px;
    background: transparent;
    cursor: pointer;
  }

  .plan-body {
    font-size: 12px;
    max-height: 200px;
    overflow-y: auto;
  }

  .analyze-chip {
    font-weight: 500;
    border-color: color-mix(in srgb, var(--wb-accent) 35%, var(--wb-border));
    color: var(--wb-accent);
  }

  .messages {
    flex: 1;
    overflow-y: auto;
    padding: 16px 14px;
    display: flex;
    flex-direction: column;
    background: var(--wb-editor-background, #1e1e1e);
  }

  .turn-list {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .turn {
    min-width: 0;
  }

  .user-turn {
    display: flex;
    justify-content: flex-end;
  }

  .user-attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
  }

  .attachment-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 11px;
    background: color-mix(in srgb, var(--wb-editor-background, #fff) 15%, transparent);
    color: var(--wb-editor-foreground, inherit);
    border: 1px solid color-mix(in srgb, var(--wb-border, #ccc) 30%, transparent);
  }

  .attachment-name {
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .user-bubble {
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 6px;
    background: var(--wb-chat-user-background, #264f78);
    border: 1px solid
      color-mix(in srgb, var(--wb-chat-user-background, #264f78) 70%, var(--wb-border));
  }

  .user-content-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .user-content-row.with-context {
    padding-top: 2px;
  }

  .user-query {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--wb-editor-foreground, #cccccc);
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }

  .user-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    margin-top: -1px;
  }

  .user-actions .footer-btn {
    width: 20px;
    height: 20px;
    padding: 0;
  }

  .assistant-block {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .message-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 4px;
    margin-top: 6px;
    padding-top: 2px;
  }

  .footer-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    opacity: 0.45;
    cursor: pointer;
    transition:
      opacity 0.12s,
      background 0.12s,
      border-color 0.12s,
      color 0.12s;
  }

  .user-bubble:hover .footer-btn,
  .footer-btn:focus-visible {
    opacity: 1;
  }

  .footer-btn:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--wb-list-hover-background, #2a2d2e) 80%, transparent);
  }

  .revert-btn:hover {
    color: var(--wb-error-foreground, #f48771);
  }

  .copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 11px;
    line-height: 1;
    opacity: 0.55;
    cursor: pointer;
    transition:
      opacity 0.12s,
      background 0.12s,
      border-color 0.12s,
      color 0.12s;
  }

  .user-bubble:hover .copy-btn,
  .assistant-block:hover .copy-btn,
  .copy-btn:focus-visible {
    opacity: 1;
  }

  .copy-btn:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--wb-list-hover-background, #2a2d2e) 80%, transparent);
    border-color: color-mix(in srgb, var(--wb-border, #3c3c3c) 70%, transparent);
    color: var(--wb-editor-foreground, #cccccc);
  }

  .user-context {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding: 3px 8px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 24%, var(--wb-border));
    font-size: 11.5px;
    line-height: 1.35;
    color: var(--wb-editor-foreground);
    align-self: flex-start;
  }

  .context-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    opacity: 0.9;
  }

  .assistant-turn {
    padding: 0 2px;
  }

  .assistant-body {
    min-width: 0;
    user-select: text;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 24px 4px;
    margin: auto 0;
    max-width: 100%;
  }

  .target-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin: 0 0 10px;
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 11.5px;
    background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 22%, var(--wb-border));
    color: var(--wb-editor-foreground);
  }

  .empty-title {
    margin: 0 0 8px;
    font-size: 15px;
    font-weight: 600;
    color: var(--wb-editor-foreground);
    letter-spacing: -0.02em;
  }

  .empty-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--wb-sidebar-foreground);
    opacity: 0.8;
  }

  .cta-btn {
    margin-top: 14px;
    padding: 6px 14px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.12s;
  }

  .cta-btn:hover {
    background: var(--wb-list-hover-background);
  }

  .suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 14px;
  }

  .suggestion-chip {
    padding: 5px 10px;
    border: 1px solid color-mix(in srgb, var(--wb-border, #3c3c3c) 90%, transparent);
    border-radius: 4px;
    background: color-mix(in srgb, var(--wb-input-background, #3c3c3c) 35%, transparent);
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 12px;
    line-height: 1.35;
    cursor: pointer;
    transition:
      background 0.12s,
      border-color 0.12s;
  }

  .suggestion-chip:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
    border-color: var(--wb-border, #3c3c3c);
  }

  .thinking {
    display: flex;
    gap: 4px;
    padding: 4px 0;
    align-items: center;
  }

  .thinking-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--wb-sidebar-foreground);
    opacity: 0.35;
    animation: pulse 1.2s ease-in-out infinite;
  }

  .thinking-dot:nth-child(2) {
    animation-delay: 0.15s;
  }
  .thinking-dot:nth-child(3) {
    animation-delay: 0.3s;
  }

  @keyframes pulse {
    0%,
    60%,
    100% {
      opacity: 0.3;
    }
    30% {
      opacity: 0.75;
    }
  }

  .error-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    padding: 8px 10px;
    border-radius: var(--radius-md, 6px);
    border: 1px solid var(--wb-error-border, #fecaca);
    background: var(--wb-error-background, #fef2f2);
    font-size: 12px;
    color: var(--wb-error-foreground, #b91c1c);
    line-height: 1.4;
  }

  .error-text {
    flex: 1;
  }

  .error-link {
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: var(--wb-error-foreground, #b91c1c);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    text-decoration: underline;
    padding: 0;
  }

  .edit-proposal {
    margin: 8px 12px;
    padding: 8px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 6px;
  }

  .edit-header {
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 6px;
  }

  .edit-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    margin-top: 8px;
  }

  .edit-actions button {
    padding: 4px 10px;
    border-radius: 4px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    background: transparent;
    cursor: pointer;
    font-size: 12px;
  }

  .edit-actions button.primary {
    background: var(--vscode-button-background, #0e639c);
    border-color: transparent;
    color: var(--vscode-button-foreground, #fff);
  }
</style>
