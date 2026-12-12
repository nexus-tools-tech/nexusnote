<script lang="ts">
  interface Props {
    message: string;
  }

  let { message }: Props = $props();
</script>

{#if message}
  <div class="truncation-banner" role="status">
    <span class="icon">⚠</span>
    <span>{message}</span>
  </div>
{/if}

<style>
  .truncation-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 6px 12px;
    padding: 6px 10px;
    border-radius: 6px;
    font-size: 11px;
    background: color-mix(in srgb, #f59e0b 12%, transparent);
    border: 1px solid color-mix(in srgb, #f59e0b 35%, transparent);
    color: var(--wb-editor-foreground);
  }
  .icon {
    opacity: 0.85;
  }
</style>
