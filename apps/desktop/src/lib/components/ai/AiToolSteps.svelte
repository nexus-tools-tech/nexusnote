<script lang="ts">
  import type { ToolStep } from '@nexus-note/ai';
  import { t } from '@nexus-note/i18n';

  interface Props {
    steps: ToolStep[];
  }

  let { steps }: Props = $props();
</script>

{#if steps.length > 0}
  <div class="tool-steps">
    <div class="header">{t('ai.toolSteps.header')}</div>
    {#each steps as step (step.id)}
      <details class="step" open={step.status === 'running'}>
        <summary>
          <span class="status" data-status={step.status}></span>
          <span class="label">{step.label || step.toolName}</span>
        </summary>
        {#if step.output}
          <pre class="output">{step.output}</pre>
        {/if}
        {#if step.error}
          <pre class="error">{step.error}</pre>
        {/if}
      </details>
    {/each}
  </div>
{/if}

<style>
  .tool-steps {
    margin: 8px 0;
    border: 1px solid var(--vscode-panel-border, #3c3c3c);
    border-radius: 6px;
    overflow: hidden;
  }
  .header {
    padding: 6px 10px;
    font-size: 11px;
    font-weight: 600;
    background: var(--vscode-sideBar-background, #252526);
  }
  .step { border-top: 1px solid var(--vscode-panel-border, #3c3c3c); }
  summary {
    cursor: pointer;
    padding: 6px 10px;
    font-size: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .status {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #888;
  }
  .status[data-status='running'] { background: #dcdcaa; }
  .status[data-status='ok'] { background: #4ec9b0; }
  .status[data-status='error'] { background: #f44747; }
  .output, .error {
    margin: 0;
    padding: 8px 10px;
    font-size: 11px;
    max-height: 120px;
    overflow: auto;
    white-space: pre-wrap;
  }
  .error { color: #f44747; }
</style>
