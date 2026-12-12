<script lang="ts">
  import type { PermissionRequestEvent, PermissionReply } from '@nexus-note/ai';
  import { t } from '@nexus-note/i18n';
  import AiDiffPreview from './AiDiffPreview.svelte';

  interface Props {
    request: PermissionRequestEvent | null;
    onReply: (id: string, reply: PermissionReply) => void;
  }

  let { request, onReply }: Props = $props();
</script>

{#if request}
  <div class="perm-overlay" role="dialog" aria-modal="true" tabindex="-1">
    <div class="perm-dialog">
      <h3>{t('ai.permission.title')}</h3>
      <p class="desc">{request.description}</p>
      <p class="meta">{request.permission} · {request.pattern}</p>
      {#if request.diff}
        <AiDiffPreview before={request.diff.split('\n---')[0] ?? ''} after={request.diff} />
      {/if}
      <div class="actions">
        <button type="button" class="reject" onclick={() => onReply(request.id, 'reject')}>
          {t('ai.permission.reject')}
        </button>
        <button type="button" onclick={() => onReply(request.id, 'once')}>
          {t('ai.permission.once')}
        </button>
        <button type="button" class="primary" onclick={() => onReply(request.id, 'always')}>
          {t('ai.permission.always')}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .perm-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10000;
  }
  .perm-dialog {
    background: var(--vscode-editor-background, #1e1e1e);
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 8px;
    padding: 16px;
    max-width: 640px;
    width: 90%;
    max-height: 80vh;
    overflow: auto;
  }
  h3 { margin: 0 0 8px; font-size: 14px; }
  .desc { margin: 0 0 4px; font-size: 13px; }
  .meta { margin: 0 0 12px; font-size: 11px; opacity: 0.7; }
  .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
  button {
    padding: 6px 12px;
    border-radius: 4px;
    border: 1px solid var(--vscode-button-border, transparent);
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    color: inherit;
    cursor: pointer;
  }
  button.primary { background: var(--vscode-button-background, #0e639c); }
  button.reject { background: transparent; }
</style>
