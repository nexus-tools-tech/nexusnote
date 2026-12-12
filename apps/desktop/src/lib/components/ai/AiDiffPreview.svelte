<script lang="ts">
  import { computeLineDiff } from '../../diff/compute-diff';

  interface Props {
    before: string;
    after: string;
    viewMode?: 'unified' | 'split';
  }

  let { before, after, viewMode = 'unified' }: Props = $props();

  const lines = $derived(computeLineDiff(before, after));
</script>

<div class="diff-preview" data-mode={viewMode}>
  {#each lines as line}
    {#if line.type === 'same'}
      <div class="line same"><span>{line.localText || ' '}</span></div>
    {:else if line.type === 'remove'}
      <div class="line remove"><span>- {line.localText}</span></div>
    {:else}
      <div class="line add"><span>+ {line.externalText}</span></div>
    {/if}
  {/each}
</div>

<style>
  .diff-preview {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 4px;
    max-height: 240px;
    overflow: auto;
  }
  .line { padding: 1px 8px; white-space: pre-wrap; word-break: break-word; }
  .same { opacity: 0.75; }
  .add { background: var(--syntax-diff-add-bg, rgba(34, 197, 94, 0.12)); }
  .remove { background: var(--syntax-diff-del-bg, rgba(248, 81, 73, 0.12)); }
</style>
