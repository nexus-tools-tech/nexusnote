<script lang="ts">
  /**
   * Re-mounts children when the active locale changes so t() labels refresh.
   * Svelte child components do not re-render when only module-level i18n state updates.
   */
  import type { Snippet } from 'svelte';
  import { getI18nTick } from '../stores/i18n.svelte';

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();
  const i18nTick = $derived(getI18nTick());
</script>

{#key i18nTick}
  {@render children()}
{/key}
