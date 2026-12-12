<script lang="ts">
  import { resolveCodiconName, type CodiconName } from './codicon-map';

  interface Props {
    name: CodiconName;
    size?: number;
    class?: string;
    title?: string;
  }

  let { name, size = 16, class: className = '', title }: Props = $props();

  const codiconId = $derived(resolveCodiconName(name));
</script>

<i
  class="codicon codicon-{codiconId} {className}"
  style:font-size="{size}px"
  aria-hidden={title ? undefined : 'true'}
  {title}
></i>
