<script lang="ts">
  import { t } from '@nexus-note/i18n';

  interface Props {
    label?: string;
  }

  let { label }: Props = $props();
  const displayLabel = $derived(label ?? t('ai.running.default'));
</script>

<div class="running" role="status" aria-live="polite">
  <span class="spinner" aria-hidden="true"></span>
  <span class="label">{displayLabel}</span>
</div>

<style>
  .running {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding: 2px 0;
    font-size: 12px;
    line-height: 1.4;
    color: var(--wb-sidebar-foreground);
    opacity: 0.88;
  }

  .spinner {
    width: 12px;
    height: 12px;
    border: 1.5px solid color-mix(in srgb, var(--wb-sidebar-foreground) 28%, transparent);
    border-top-color: var(--wb-accent, #007acc);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
