<script lang="ts">
  import { t } from '@nexus-note/i18n';
  import AiDiffPreview from './AiDiffPreview.svelte';

  export interface PatchProposal {
    path: string;
    before: string;
    after: string;
    diff: string;
  }

  interface Props {
    patches: PatchProposal[];
    onAccept: (path: string) => void;
    onReject: (path: string) => void;
    onAcceptAll: () => void;
  }

  let { patches, onAccept, onReject, onAcceptAll }: Props = $props();
</script>

{#if patches.length > 0}
  <div class="patch-review">
    <div class="header">
      <span>{t('ai.patch.title', { count: patches.length })}</span>
      <button type="button" class="accept-all" onclick={onAcceptAll}>{t('ai.patch.acceptAll')}</button>
    </div>
    {#each patches as patch (patch.path)}
      <div class="patch-item">
        <div class="path">{patch.path}</div>
        <AiDiffPreview before={patch.before} after={patch.after} />
        <div class="actions">
          <button type="button" onclick={() => onReject(patch.path)}>{t('ai.patch.reject')}</button>
          <button type="button" class="primary" onclick={() => onAccept(patch.path)}>{t('ai.patch.apply')}</button>
        </div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .patch-review {
    margin: 8px 0;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 6px;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 10px;
    font-size: 12px;
    font-weight: 600;
  }
  .patch-item { padding: 8px 10px; border-top: 1px solid var(--vscode-panel-border, #3c3c3c); }
  .path { font-size: 11px; margin-bottom: 6px; opacity: 0.85; }
  .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }
  button {
    padding: 4px 10px;
    border-radius: 4px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 12px;
  }
  button.primary { background: var(--vscode-button-background, #0e639c); border-color: transparent; }
  .accept-all { font-size: 11px; }
</style>
