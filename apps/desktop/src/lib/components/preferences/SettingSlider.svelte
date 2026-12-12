<script lang="ts">
  interface Props {
    value: number;
    min: number;
    max: number;
    step?: number;
    format?: (v: number) => string;
    onchange: (value: number) => void;
  }

  let { value, min, max, step = 1, format, onchange }: Props = $props();

  const display = $derived(format ? format(value) : String(value));
</script>

<div class="slider-wrap">
  <span class="slider-value">{display}</span>
  <input
    type="range"
    {min}
    {max}
    {step}
    {value}
    oninput={(e) => onchange(parseFloat((e.target as HTMLInputElement).value))}
  />
</div>

<style>
  .slider-wrap {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 180px;
  }

  .slider-value {
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--wb-accent);
    min-width: 42px;
    text-align: right;
  }

  input[type='range'] {
    flex: 1;
    height: 4px;
    accent-color: var(--wb-accent);
    cursor: pointer;
  }
</style>
