<script lang="ts">
  interface Option {
    value: string;
    label: string;
  }

  interface Props {
    value: string;
    options: Option[];
    onchange: (value: string) => void;
  }

  let { value, options, onchange }: Props = $props();
</script>

<select {value} onchange={(e) => onchange((e.target as HTMLSelectElement).value)}>
  {#each options as opt (opt.value)}
    <option value={opt.value}>{opt.label}</option>
  {/each}
</select>

<style>
  select {
    min-width: 160px;
    padding: 6px 28px 6px 10px;
    border: 1px solid var(--wb-border);
    border-radius: 6px;
    background: var(--wb-editor-background);
    color: var(--wb-editor-foreground);
    font-size: 12px;
    cursor: pointer;
    appearance: none;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 8px center;
  }

  select:focus {
    outline: 2px solid color-mix(in srgb, var(--wb-accent) 40%, transparent);
    outline-offset: 1px;
  }
</style>
