<script lang="ts">
  import { t } from '@nexus-note/i18n';
  import Modal from '../ui/Modal.svelte';
  import Codicon from '../ui/Codicon.svelte';
  import {
    isDefaultHandlerPromptOpen,
    resolveDefaultHandler,
  } from '../stores/default-handler-prompt.svelte';

  const visible = $derived(isDefaultHandlerPromptOpen());

  function choose(setDefault: boolean): void {
    resolveDefaultHandler(setDefault);
  }
</script>

{#if visible}
  <Modal title={t('close.defaultHandlerTitle')} width="440px" onClose={() => choose(false)}>
    <div class="prompt">
      <div class="prompt-main">
        <div class="prompt-icon" aria-hidden="true">
          <Codicon name="info" size={22} />
        </div>
        <div class="prompt-copy">
          <p class="prompt-message">{t('close.defaultHandlerPrompt')}</p>
          <div class="extensions" aria-hidden="true">
            <span class="ext-chip">.md</span>
            <span class="ext-chip">.markdown</span>
            <span class="ext-chip">.mdx</span>
          </div>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="btn-primary" onclick={() => choose(true)}>
          {t('close.setAsDefault')}
        </button>
        <button type="button" class="btn-secondary" onclick={() => choose(false)}>
          {t('close.notNow')}
        </button>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .prompt {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding-top: 2px;
  }

  .prompt-main {
    display: flex;
    gap: 14px;
    align-items: flex-start;
  }

  .prompt-copy {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .prompt-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
    color: var(--wb-accent);
    flex-shrink: 0;
  }

  .prompt-message {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--wb-editor-foreground);
  }

  .extensions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ext-chip {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--wb-input-background);
    color: var(--wb-sidebar-foreground);
    border: 1px solid var(--wb-border);
  }

  .actions {
    display: flex;
    flex-direction: row-reverse;
    justify-content: flex-start;
    gap: 10px;
    margin-top: 4px;
    padding-top: 4px;
  }

  .btn-primary,
  .btn-secondary {
    padding: 7px 16px;
    border-radius: 6px;
    font-size: 13px;
    cursor: pointer;
    border: none;
    transition:
      background 0.15s,
      opacity 0.15s;
  }

  .btn-primary {
    background: var(--wb-accent);
    color: #fff;
    font-weight: 500;
  }

  .btn-primary:hover {
    filter: brightness(1.06);
  }

  .btn-secondary {
    background: transparent;
    color: var(--wb-editor-foreground);
    border: 1px solid var(--wb-border);
  }

  .btn-secondary:hover {
    background: var(--wb-border);
  }
</style>
