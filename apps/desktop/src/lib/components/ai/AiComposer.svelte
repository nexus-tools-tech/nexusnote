<script lang="ts">
  import Codicon from '../../ui/Codicon.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import PillDropdown from '../../ui/PillDropdown.svelte';
  import { t } from '@nexus-note/i18n';
  import {
    getComposerPendingSelection,
    clearComposerPendingSelection,
    getComposerAttachedContexts,
    addComposerAttachedContext,
    removeComposerAttachedContext,
  } from '../../stores/ai-chat.svelte';
  import type { AttachedContextItem } from '@nexus-note/ai';
  import AddContextPopover from './AddContextPopover.svelte';
  import type { ChatMode } from '../../stores/ai-chat.svelte';
  import { fileTypeBadge, formatComposerContextChip } from '../../ai/composer-context';
  import { openPreferencesToAi } from '../../stores/ui.svelte';

  interface ModelOption {
    id: string;
    label: string;
  }

  interface Props {
    disabled?: boolean;
    placeholder?: string;
    streaming?: boolean;
    mode?: ChatMode;
    onModeChange?: (mode: ChatMode) => void;
    models?: ModelOption[];
    selectedModelId?: string;
    showClear?: boolean;
    focusNonce?: number;
    onSend: (text: string) => void;
    onStop?: () => void;
    onClear?: () => void;
    onModelChange?: (modelId: string) => void;
    onOpenSettings?: () => void;
  }

  let {
    disabled = false,
    placeholder,
    streaming = false,
    mode = 'ask',
    onModeChange,
    models = [],
    selectedModelId = '',
    showClear = false,
    focusNonce = 0,
    onSend,
    onStop,
    onClear,
    onModelChange,
    onOpenSettings,
  }: Props = $props();

  let draft = $state('');
  let textareaEl: HTMLTextAreaElement | undefined = $state();

  let addContextOpen = $state(false);
  let addContextBtnEl: HTMLButtonElement | undefined = $state();

  const attachedContexts = $derived(getComposerAttachedContexts());
  const pendingSelection = $derived(getComposerPendingSelection());
  const canSend = $derived(Boolean(draft.trim() || pendingSelection || attachedContexts.length > 0));

  function toggleAddContext(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (disabled || streaming) return;
    addContextOpen = !addContextOpen;
  }

  function handleCloseAddContext() {
    addContextOpen = false;
  }

  function isContextAttached(filePath: string): boolean {
    return attachedContexts.some((c) => c.path === filePath);
  }

  function handleAddAttached(item: AttachedContextItem) {
    addComposerAttachedContext(item);
  }

  function handleRemoveAttachedByPath(filePath: string) {
    const match = attachedContexts.find((c) => c.path === filePath);
    if (match) removeComposerAttachedContext(match.id);
  }

  const inputPlaceholder = $derived(
    placeholder ??
      (disabled ? t('ai.composer.disabledPlaceholder') : t('ai.composer.placeholder')),
  );

  const selectedLabel = $derived(
    models.find((m) => m.id === selectedModelId)?.label ?? t('ai.composer.selectModel'),
  );

  function autoResize() {
    if (!textareaEl) return;
    textareaEl.style.height = 'auto';
    textareaEl.style.height = `${Math.min(textareaEl.scrollHeight, 200)}px`;
  }

  $effect(() => {
    draft;
    pendingSelection;
    autoResize();
  });

  $effect(() => {
    void focusNonce;
    if (focusNonce > 0) {
      requestAnimationFrame(() => textareaEl?.focus());
    }
  });

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  function submit() {
    const text = draft.trim();
    if (!canSend || disabled || streaming) return;
    onSend(text);
    draft = '';
    requestAnimationFrame(autoResize);
    textareaEl?.focus();
  }

  function handleStop() {
    onStop?.();
  }

  const modelOptions = $derived(models.map((m) => ({ value: m.id, label: m.label })));

  function removePendingSelection() {
    clearComposerPendingSelection();
    textareaEl?.focus();
  }

  function handleOpenSettings(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (onOpenSettings) onOpenSettings();
    else openPreferencesToAi();
  }
</script>

<div class="composer">
  <div class="composer-box" class:disabled class:streaming>
    <div class="composer-input">
      {#if pendingSelection || attachedContexts.length > 0}
        <div class="context-row">
          {#if pendingSelection}
            <span class="context-chip" title={formatComposerContextChip(pendingSelection)}>
              <span class="chip-badge">{fileTypeBadge(pendingSelection.fileName)}</span>
              <span class="chip-name">{pendingSelection.fileName}</span>
              <span class="chip-range">
                ({pendingSelection.startLine === pendingSelection.endLine
                  ? pendingSelection.startLine
                  : `${pendingSelection.startLine}-${pendingSelection.endLine}`})
              </span>
              <button
                type="button"
                class="chip-remove"
                onclick={removePendingSelection}
                aria-label={t('ai.composer.removeContext')}
              >
                <Codicon name="close" size={10} />
              </button>
            </span>
          {/if}

          {#each attachedContexts as ctx (ctx.id)}
            <span class="context-chip" title={ctx.relativePath || ctx.path}>
              <span class="chip-icon">
                <Codicon name={ctx.type === 'folder' ? 'folder' : 'file'} size={12} />
              </span>
              <span class="chip-name">{ctx.name}</span>
              {#if ctx.relativePath && ctx.relativePath !== ctx.name}
                <span class="chip-range">{ctx.relativePath.split('/').slice(0, -1).join('/')}</span>
              {/if}
              <button
                type="button"
                class="chip-remove"
                onclick={() => removeComposerAttachedContext(ctx.id)}
                aria-label={t('ai.composer.removeContext')}
              >
                <Codicon name="close" size={10} />
              </button>
            </span>
          {/each}
        </div>
      {/if}
      <textarea
        bind:this={textareaEl}
        bind:value={draft}
        class="input"
        placeholder={inputPlaceholder}
        {disabled}
        onkeydown={handleKeydown}
        oninput={autoResize}
        rows={1}
      ></textarea>
    </div>

    <div class="composer-footer">
      <div class="footer-left">
        <button
          bind:this={addContextBtnEl}
          type="button"
          class="add-context-btn"
          class:active={addContextOpen}
          title={t('ai.composer.addContext')}
          aria-label={t('ai.composer.addContext')}
          disabled={disabled || streaming}
          onclick={toggleAddContext}
        >
          <Codicon name="add" size={13} />
        </button>

        {#if addContextOpen}
          <AddContextPopover
            triggerEl={addContextBtnEl}
            onClose={handleCloseAddContext}
            onAddFile={handleAddAttached}
            onRemoveFile={handleRemoveAttachedByPath}
            isAttached={isContextAttached}
          />
        {/if}

        {#if modelOptions.length > 0}
          <PillDropdown
            value={selectedModelId}
            options={modelOptions}
            icon="layers"
            title={selectedLabel}
            ariaLabel={t('ai.composer.selectModel')}
            disabled={streaming || disabled}
            maxWidth="180px"
            onchange={(v) => onModelChange?.(v)}
          />
        {/if}
        {#if showClear}
          <IconButton
            name="trash"
            size={13}
            label={t('ai.composer.clear')}
            disabled={streaming}
            onclick={() => onClear?.()}
          />
        {/if}
        <button
          type="button"
          class="settings-btn"
          title={t('ai.composer.settings')}
          aria-label={t('ai.composer.settings')}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={handleOpenSettings}
        >
          <Codicon name="settings-gear" size={13} />
        </button>
      </div>

      <div class="footer-right">
        {#if streaming}
          <button
            type="button"
            class="send-btn stop"
            onclick={handleStop}
            title={t('ai.composer.stop')}
            aria-label={t('ai.composer.stop')}
          >
            <Codicon name="debug-stop" size={12} />
          </button>
        {:else}
          <button
            type="button"
            class="send-btn"
            disabled={disabled || !canSend}
            onclick={submit}
            title={t('ai.composer.send')}
            aria-label={t('ai.composer.send')}
          >
            <Codicon name="arrow-up" size={14} />
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .composer {
    flex-shrink: 0;
    padding: 8px 12px 12px;
    border-top: 1px solid var(--wb-panel-border, var(--wb-border));
    background: var(--wb-panel-background, #252526);
  }

  .composer-box {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--wb-border, #3c3c3c);
    border-radius: 8px;
    background: var(--wb-editor-background, #1e1e1e);
    overflow: hidden;
    transition: border-color 0.12s;
  }

  .composer-box:focus-within:not(.disabled) {
    border-color: var(--wb-focus-border, var(--wb-accent));
  }

  .composer-box.disabled {
    opacity: 0.55;
  }

  .composer-input {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .context-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 10px 12px 0;
  }

  .context-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 3px 6px 3px 5px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--wb-accent) 12%, var(--wb-editor-background));
    border: 1px solid color-mix(in srgb, var(--wb-accent) 22%, var(--wb-border));
    color: var(--wb-editor-foreground);
    font-size: 12px;
    line-height: 1.3;
    min-width: 0;
  }

  .chip-badge {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.02em;
    opacity: 0.55;
    font-family: var(--font-mono);
  }

  .chip-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: 11.5px;
  }

  .chip-range {
    flex-shrink: 0;
    opacity: 0.72;
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .chip-remove {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    margin-left: 2px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    cursor: pointer;
    opacity: 0.55;
  }

  .chip-remove:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--wb-border) 50%, transparent);
  }

  .input {
    width: 100%;
    min-height: 44px;
    max-height: 200px;
    padding: 10px 14px 6px;
    border: none;
    background: transparent;
    color: var(--wb-input-foreground, var(--wb-editor-foreground));
    font-size: 13px;
    line-height: 1.5;
    resize: none;
    font-family: var(--font-latin);
    box-sizing: border-box;
    overflow-y: auto;
  }

  .input:focus {
    outline: none;
  }

  .input::placeholder {
    color: var(--wb-sidebar-foreground);
    opacity: 0.5;
  }

  .composer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px 8px 10px;
  }

  .footer-left {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }

  .settings-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0.7;
    flex-shrink: 0;
    position: relative;
    z-index: 2;
    pointer-events: auto;
    -webkit-app-region: no-drag;
    app-region: no-drag;
  }

  .settings-btn:hover {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }

  .footer-right {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .send-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 4px;
    background: var(--wb-accent, #007acc);
    color: #ffffff;
    cursor: pointer;
    opacity: 0.92;
    transition: opacity 0.12s;
  }

  .send-btn:hover:not(:disabled) {
    opacity: 1;
  }

  .send-btn:disabled {
    opacity: 0.25;
    cursor: not-allowed;
  }

  .send-btn.stop {
    background: transparent;
    color: var(--wb-sidebar-foreground);
    border: 1px solid var(--wb-border);
    opacity: 1;
  }

  
  .add-context-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid color-mix(in srgb, var(--wb-border, #444) 60%, transparent);
    border-radius: 50%;
    background: color-mix(in srgb, var(--wb-editor-foreground, #fff) 8%, transparent);
    color: var(--wb-sidebar-foreground, #aaa);
    cursor: pointer;
    flex-shrink: 0;
    transition: all 0.15s ease;
  }

  .add-context-btn:hover:not(:disabled) {
    color: var(--wb-editor-foreground, #fff);
    background: color-mix(in srgb, var(--wb-accent, #007acc) 25%, transparent);
    border-color: var(--wb-accent, #007acc);
  }

  .add-context-btn.active {
    color: #ffffff;
    background: var(--wb-accent, #007acc);
    border-color: var(--wb-accent, #007acc);
  }

  .add-context-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .chip-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0.8;
  }

  .send-btn.stop:hover {
    background: var(--wb-list-hover-background);
  }
</style>
