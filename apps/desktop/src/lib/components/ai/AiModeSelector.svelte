<script lang="ts">
  import type { IntelMode } from '@nexus-note/ai';
  import { t } from '@nexus-note/i18n';

  interface Props {
    mode: IntelMode;
    onChange: (mode: IntelMode) => void;
  }

  let { mode, onChange }: Props = $props();

  const modes: { id: IntelMode; labelKey: string }[] = [
    { id: 'auto', labelKey: 'ai.mode.auto' },
    { id: 'document', labelKey: 'ai.mode.document' },
    { id: 'general', labelKey: 'ai.mode.general' },
    { id: 'agent', labelKey: 'ai.mode.agent' },
  ];
</script>

<div class="mode-selector" role="tablist" aria-label={t('ai.mode.aria')}>
  {#each modes as m}
    <button
      type="button"
      role="tab"
      aria-selected={mode === m.id}
      class:active={mode === m.id}
      onclick={() => onChange(m.id)}
    >{t(m.labelKey)}</button>
  {/each}
</div>

<style>
  .mode-selector {
    display: flex;
    gap: 4px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--vscode-panel-border, #3c3c3c);
  }
  button {
    padding: 2px 8px;
    font-size: 11px;
    border-radius: 4px;
    border: 1px solid transparent;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  button.active {
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    border-color: var(--vscode-panel-border, #3c3c3c);
  }
</style>
