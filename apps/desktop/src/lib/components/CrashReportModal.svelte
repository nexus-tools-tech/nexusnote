<script lang="ts">
  import { t } from '@nexus-note/i18n';
  import Modal from '../ui/Modal.svelte';
  import Codicon from '../ui/Codicon.svelte';
  import {
    getActiveCrashPrompt,
    isCrashModalOpen,
    confirmSendCrashReport,
    dismissCrashReport,
  } from '../services/crash-reporter.svelte';

  const visible = $derived(isCrashModalOpen());
  const prompt = $derived(getActiveCrashPrompt());

  let rememberChoice = $state(false);
  let showDetails = $state(false);
  let isSending = $state(false);
  let copiedError = $state(false);
  let copiedPayload = $state(false);

  async function copyError(): Promise<void> {
    if (!prompt) return;
    const text = prompt.stack ? `${prompt.summary}\n\n${prompt.stack}` : prompt.summary;
    try {
      await navigator.clipboard.writeText(text);
      copiedError = true;
      setTimeout(() => (copiedError = false), 2000);
    } catch {
      // ignore clipboard error
    }
  }

  async function copyPayload(): Promise<void> {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(prompt.rawPayload, null, 2));
      copiedPayload = true;
      setTimeout(() => (copiedPayload = false), 2000);
    } catch {
      // ignore clipboard error
    }
  }

  async function handleSend(): Promise<void> {
    if (isSending) return;
    isSending = true;
    try {
      await confirmSendCrashReport(rememberChoice);
    } finally {
      isSending = false;
    }
  }

  async function handleDismiss(): Promise<void> {
    if (isSending) return;
    await dismissCrashReport(rememberChoice);
  }
</script>

{#if visible && prompt}
  <Modal
    title={prompt.isBackendPanic
      ? t('crashReport.titleBackendPanic')
      : prompt.source === 'manual_test'
        ? t('crashReport.titleManualTest')
        : t('crashReport.titleFrontend')}
    width="560px"
    onClose={handleDismiss}
  >
    <div class="crash-dialog">
      <!-- Status Notice -->
      <div class="status-banner" class:panic={prompt.isBackendPanic}>
        <div class="status-icon" aria-hidden="true">
          <Codicon name={prompt.isBackendPanic ? 'error' : 'warning'} size={20} />
        </div>
        <p class="status-desc">
          {prompt.isBackendPanic
            ? t('crashReport.descBackendPanic')
            : t('crashReport.descFrontend')}
        </p>
      </div>

      <!-- Core Error Card (Main Focus) -->
      <div class="error-card" class:panic={prompt.isBackendPanic}>
        <div class="error-card-header">
          <div class="error-meta-badges">
            <span class="badge-type">
              <span class="badge-dot"></span>
              {prompt.title}
            </span>
            <span class="badge-source">
              {prompt.isBackendPanic ? 'Rust Core' : prompt.source === 'manual_test' ? 'Test' : 'UI Thread'}
            </span>
            <span class="badge-time">
              {new Date(prompt.timestamp).toLocaleTimeString()}
            </span>
          </div>

          <button
            type="button"
            class="btn-copy-error"
            onclick={copyError}
            title={copiedError ? t('crashReport.copied') : t('crashReport.copyError')}
          >
            <Codicon name={copiedError ? 'check' : 'copy'} size={13} />
            <span>{copiedError ? t('crashReport.copied') : t('crashReport.copyError')}</span>
          </button>
        </div>

        <div class="error-card-body">
          <div class="error-message-content">
            {prompt.summary}
          </div>
        </div>

        {#if prompt.stack}
          <div class="error-stack-preview">
            <div class="stack-caption">{t('crashReport.stackTrace')}</div>
            <pre class="stack-snippet">{prompt.stack.split('\n').slice(0, 3).join('\n')}</pre>
          </div>
        {/if}
      </div>

      <!-- Privacy Guarantee (Subtle & Reassuring) -->
      <div class="privacy-note">
        <div class="privacy-note-icon" aria-hidden="true">
          <Codicon name="shield" size={15} />
        </div>
        <div class="privacy-note-content">
          <span class="privacy-tag">{t('crashReport.privacyBadge')}</span>
          <span class="privacy-text">{t('crashReport.privacyGuarantee')}</span>
        </div>
      </div>

      <!-- Collapsible Report Details -->
      <div class="details-section">
        <button
          type="button"
          class="details-toggle"
          onclick={() => (showDetails = !showDetails)}
          aria-expanded={showDetails}
        >
          <Codicon name={showDetails ? 'chevron-down' : 'chevron-right'} size={14} />
          <span class="toggle-label">
            {showDetails ? t('crashReport.hideDetails') : t('crashReport.viewDetails')}
          </span>
        </button>

        {#if showDetails}
          <div class="details-container">
            <div class="details-header">
              <span class="details-caption">{t('crashReport.payload')}</span>
              <button
                type="button"
                class="btn-copy-sm"
                onclick={copyPayload}
                title={copiedPayload ? t('crashReport.copied') : t('crashReport.copyError')}
              >
                <Codicon name={copiedPayload ? 'check' : 'copy'} size={12} />
                <span>{copiedPayload ? t('crashReport.copied') : t('crashReport.copyError')}</span>
              </button>
            </div>
            <pre class="json-preview">{JSON.stringify(prompt.rawPayload, null, 2)}</pre>
          </div>
        {/if}
      </div>

      <!-- Footer: Remember Checkbox & Actions -->
      <div class="dialog-footer">
        <label class="remember-row">
          <input type="checkbox" bind:checked={rememberChoice} />
          <span class="remember-label">{t('crashReport.rememberChoice')}</span>
        </label>

        <div class="actions">
          <button
            type="button"
            class="btn-secondary"
            onclick={handleDismiss}
            disabled={isSending}
          >
            {t('crashReport.dismiss')}
          </button>
          <button
            type="button"
            class="btn-primary"
            onclick={handleSend}
            disabled={isSending}
          >
            {#if isSending}
              <Codicon name="loading" size={15} class="spin" />
              <span>{t('crashReport.sending')}</span>
            {:else}
              <Codicon name="send" size={14} />
              <span>{t('crashReport.send')}</span>
            {/if}
          </button>
        </div>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .crash-dialog {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-top: 2px;
    color: var(--wb-foreground, #1e1e1e);
    font-size: 13px;
    line-height: 1.5;
  }

  /* ── Status Banner ──────────────────────────────────────────────────────── */
  .status-banner {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 10px 14px;
    border-radius: 9px;
    background: color-mix(in srgb, #f59e0b 10%, transparent);
    border: 1px solid color-mix(in srgb, #f59e0b 25%, transparent);
    color: var(--wb-foreground, #1e1e1e);
  }

  .status-banner.panic {
    background: color-mix(in srgb, #ef4444 10%, transparent);
    border-color: color-mix(in srgb, #ef4444 25%, transparent);
  }

  .status-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: color-mix(in srgb, #f59e0b 20%, transparent);
    color: #d97706;
    flex-shrink: 0;
  }

  .status-banner.panic .status-icon {
    background: color-mix(in srgb, #ef4444 20%, transparent);
    color: #ef4444;
  }

  :global(.dark) .status-icon,
  :global([data-color-scheme='dark']) .status-icon {
    color: #fbbf24;
  }

  :global(.dark) .status-banner.panic .status-icon,
  :global([data-color-scheme='dark']) .status-banner.panic .status-icon {
    color: #f87171;
  }

  .status-desc {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--wb-foreground, #374151);
  }

  /* ── Core Error Card (Main Focus) ───────────────────────────────────────── */
  .error-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    background: color-mix(in srgb, #ef4444 5%, var(--wb-editor-background, #ffffff));
    border: 1px solid color-mix(in srgb, #ef4444 28%, var(--wb-border, #d4d4d4));
    border-left: 4px solid #ef4444;
    border-radius: 9px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  }

  .error-card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .error-meta-badges {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .badge-type {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 700;
    font-family: var(--font-mono, monospace);
    background: color-mix(in srgb, #ef4444 14%, transparent);
    color: #dc2626;
    border: 1px solid color-mix(in srgb, #ef4444 25%, transparent);
  }

  :global(.dark) .badge-type,
  :global([data-color-scheme='dark']) .badge-type {
    color: #fca5a5;
    background: color-mix(in srgb, #ef4444 22%, transparent);
  }

  .badge-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #ef4444;
    box-shadow: 0 0 6px #ef4444;
  }

  .badge-source {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 11px;
    font-weight: 500;
    background: color-mix(in srgb, var(--wb-foreground, #000) 6%, transparent);
    color: var(--wb-sidebar-foreground, #6b7280);
    border: 1px solid color-mix(in srgb, var(--wb-border, #ccc) 50%, transparent);
  }

  .badge-time {
    font-size: 11px;
    font-family: var(--font-mono, monospace);
    color: var(--wb-sidebar-foreground, #6b7280);
    opacity: 0.8;
  }

  .btn-copy-error {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 500;
    background: color-mix(in srgb, var(--wb-foreground, #000) 5%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-border, #ccc) 70%, transparent);
    color: var(--wb-foreground, #374151);
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-copy-error:hover {
    background: color-mix(in srgb, var(--wb-foreground, #000) 10%, transparent);
    color: var(--wb-accent, #005fb8);
  }

  .error-card-body {
    padding: 4px 0 2px;
  }

  .error-message-content {
    font-family: var(--font-mono, Consolas, monospace);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.5;
    color: #991b1b;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 96px;
    overflow-y: auto;
  }

  :global(.dark) .error-message-content,
  :global([data-color-scheme='dark']) .error-message-content {
    color: #fca5a5;
  }

  .error-stack-preview {
    margin-top: 4px;
    padding-top: 8px;
    border-top: 1px dashed color-mix(in srgb, #ef4444 20%, transparent);
  }

  .stack-caption {
    font-size: 11px;
    font-weight: 600;
    color: var(--wb-sidebar-foreground, #6b7280);
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .stack-snippet {
    margin: 0;
    font-family: var(--font-mono, monospace);
    font-size: 11px;
    line-height: 1.4;
    color: var(--wb-sidebar-foreground, #4b5563);
    white-space: pre-wrap;
    word-break: break-all;
    max-height: 52px;
    overflow-y: auto;
  }

  /* ── Privacy Note ───────────────────────────────────────────────────────── */
  .privacy-note {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 9px 12px;
    background: color-mix(in srgb, var(--wb-foreground, #000) 3%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-border, #ccc) 45%, transparent);
    border-radius: 8px;
    font-size: 11.5px;
    line-height: 1.45;
  }

  .privacy-note-icon {
    display: flex;
    align-items: center;
    color: #10b981;
    margin-top: 1px;
    flex-shrink: 0;
  }

  .privacy-note-content {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .privacy-tag {
    font-weight: 600;
    color: #059669;
    font-size: 11px;
  }

  :global(.dark) .privacy-tag,
  :global([data-color-scheme='dark']) .privacy-tag {
    color: #34d399;
  }

  .privacy-text {
    color: var(--wb-sidebar-foreground, #6b7280);
  }

  /* ── Collapsible Details ────────────────────────────────────────────────── */
  .details-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .details-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: none;
    border: none;
    padding: 2px 0;
    color: var(--wb-accent, #005fb8);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    align-self: flex-start;
    transition: opacity 0.15s ease;
  }

  .details-toggle:hover {
    text-decoration: underline;
    opacity: 0.85;
  }

  .details-container {
    display: flex;
    flex-direction: column;
    border-radius: 8px;
    overflow: hidden;
    background: #0f172a;
    border: 1px solid #1e293b;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  }

  .details-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 12px;
    background: rgba(255, 255, 255, 0.04);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .details-caption {
    font-size: 11px;
    font-family: var(--font-mono, monospace);
    color: #94a3b8;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .btn-copy-sm {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 11px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.15);
    color: #cbd5e1;
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .btn-copy-sm:hover {
    background: rgba(255, 255, 255, 0.16);
    color: #ffffff;
  }

  .json-preview {
    margin: 0;
    padding: 12px;
    max-height: 180px;
    overflow-y: auto;
    font-size: 11.5px;
    font-family: var(--font-mono, monospace);
    line-height: 1.45;
    color: #38bdf8;
    white-space: pre-wrap;
    word-break: break-all;
  }

  /* ── Footer & Actions ───────────────────────────────────────────────────── */
  .dialog-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 4px;
    flex-wrap: wrap;
  }

  .remember-row {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    font-size: 12px;
    color: var(--wb-sidebar-foreground, #6b7280);
    user-select: none;
  }

  .remember-row input[type='checkbox'] {
    cursor: pointer;
    accent-color: var(--wb-accent, #005fb8);
    width: 15px;
    height: 15px;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .btn-primary,
  .btn-secondary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 16px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-secondary {
    background: color-mix(in srgb, var(--wb-foreground, #000) 5%, transparent);
    border: 1px solid var(--wb-border, #d4d4d4);
    color: var(--wb-foreground, #1e1e1e);
  }

  .btn-secondary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wb-foreground, #000) 10%, transparent);
  }

  .btn-primary {
    background: var(--wb-accent, #005fb8);
    border: 1px solid transparent;
    color: #ffffff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
  }

  .btn-primary:hover:not(:disabled) {
    filter: brightness(1.1);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
  }

  .btn-primary:disabled,
  .btn-secondary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }
</style>
