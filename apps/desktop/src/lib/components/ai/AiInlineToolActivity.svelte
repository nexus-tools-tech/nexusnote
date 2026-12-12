<script lang="ts">
  import type { ToolStep } from '@nexus-note/ai';
  import { friendlyToolLabel } from '../../ai/tool-labels';
  import { t } from '@nexus-note/i18n';
  import Codicon from '../../ui/Codicon.svelte';

  interface Props {
    steps: ToolStep[];
  }

  let { steps }: Props = $props();
</script>

{#if steps.length > 0}
  <div class="activity" aria-label={t('ai.toolActivity.aria')}>
    {#each steps as step (step.id)}
      <div class="activity-row" data-status={step.status}>
        <span class="icon-wrap">
          {#if step.status === 'running'}
            <span class="spinner" aria-hidden="true"></span>
          {:else if step.status === 'error'}
            <Codicon name="alert-triangle" size={12} />
          {:else}
            <Codicon name="check" size={12} />
          {/if}
        </span>
        <span class="label">{step.label || friendlyToolLabel(step.toolName, step.status)}</span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .activity {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 10px;
    padding-left: 2px;
  }

  .activity-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--wb-sidebar-foreground);
    opacity: 0.82;
  }

  .activity-row[data-status='running'] {
    opacity: 0.95;
    color: var(--wb-editor-foreground);
  }

  .activity-row[data-status='error'] {
    color: var(--wb-error-foreground, #f48771);
    opacity: 1;
  }

  .activity-row[data-status='ok'] .label {
    opacity: 0.72;
  }

  .icon-wrap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    opacity: 0.75;
  }

  .activity-row[data-status='ok'] .icon-wrap {
    color: #4ec9b0;
    opacity: 1;
  }

  .activity-row[data-status='error'] .icon-wrap {
    opacity: 1;
  }

  .spinner {
    width: 10px;
    height: 10px;
    border: 1.5px solid color-mix(in srgb, var(--wb-sidebar-foreground) 30%, transparent);
    border-top-color: var(--wb-accent, #007acc);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
