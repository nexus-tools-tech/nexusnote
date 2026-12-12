<script lang="ts">
  import { t } from '@nexus-note/i18n';

  interface Props {
    visible: boolean;
    onRevert: () => void;
  }

  let { visible, onRevert }: Props = $props();
</script>

{#if visible}
  <div class="revert-bar">
    <span>{t('ai.revert.message')}</span>
    <button type="button" onclick={onRevert}>{t('ai.revert.action')}</button>
  </div>
{/if}

<style>
  .revert-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    font-size: 12px;
    background: var(--vscode-inputValidation-warningBackground, #352a05);
    border-bottom: 1px solid var(--vscode-panel-border, #3c3c3c);
  }
  button {
    padding: 4px 10px;
    border-radius: 4px;
    border: none;
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #fff);
    cursor: pointer;
    font-size: 11px;
  }
</style>
