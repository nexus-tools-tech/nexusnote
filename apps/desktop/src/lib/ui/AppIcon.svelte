<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 16 }: Props = $props();
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 512 512"
  fill="none"
  aria-hidden="true"
  class="app-icon"
>
  <rect x="8" y="8" width="496" height="496" rx="112" fill="#FFFFFF" stroke="#D1D5DB" stroke-width="8" />
  <rect x="72" y="72" width="172" height="172" rx="36" fill="#0969DA" />
  <rect x="268" y="72" width="172" height="172" rx="36" fill="#CF222E" />
  <rect x="72" y="268" width="172" height="172" rx="36" fill="#8250DF" />
  <rect x="268" y="268" width="172" height="172" rx="36" fill="#4B5563" />
</svg>

<style>
  .app-icon {
    display: block;
    flex-shrink: 0;
  }
</style>
