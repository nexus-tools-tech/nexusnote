<script lang="ts">
  import { tick } from 'svelte';
  import Codicon from './Codicon.svelte';
  import type { CodiconName } from './codicon-map';

  interface Option {
    value?: string;
    id?: string;
    label: string;
  }

  interface Props {
    value: string;
    options: Option[];
    icon?: CodiconName;
    title?: string;
    ariaLabel?: string;
    disabled?: boolean;
    rounded?: boolean;
    maxWidth?: string;
    onchange: (value: string) => void;
  }

  let {
    value,
    options,
    icon,
    title,
    ariaLabel,
    disabled = false,
    rounded = false,
    maxWidth,
    onchange,
  }: Props = $props();

  let open = $state(false);
  let rootEl: HTMLDivElement | undefined = $state();
  let triggerEl: HTMLButtonElement | undefined = $state();
  let menuEl: HTMLDivElement | undefined = $state();
  let menuStyle = $state('');

  const items = $derived(
    options.map((opt, index) => ({
      value: opt.value ?? opt.id ?? String(index),
      label: opt.label,
    })),
  );

  const selectedLabel = $derived(items.find((o) => o.value === value)?.label ?? '');

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  function placeMenu() {
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const minWidth = Math.max(rect.width, 168);
    const maxMenuWidth = Math.min(280, window.innerWidth - 16);
    const width = Math.min(Math.max(minWidth, 168), maxMenuWidth);
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const gap = 4;
    menuStyle = [
      `position:fixed`,
      `left:${left}px`,
      `bottom:${Math.max(8, window.innerHeight - rect.top + gap)}px`,
      `width:${width}px`,
      `z-index:100000`,
    ].join(';');
  }

  async function toggle(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    open = !open;
    if (open) {
      await tick();
      placeMenu();
    }
  }

  function select(next: string) {
    if (next !== value) onchange(next);
    open = false;
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (!open) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (rootEl?.contains(target) || menuEl?.contains(target)) return;
    open = false;
  }

  $effect(() => {
    if (!open) return;
    placeMenu();
    const onReposition = () => placeMenu();
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  });
</script>

<svelte:window onpointerdown={handleWindowPointerDown} />

<div
  class="pill-dropdown"
  class:rounded
  bind:this={rootEl}
  style={maxWidth ? `max-width: ${maxWidth}` : undefined}
>
  <button
    type="button"
    class="pill-trigger"
    class:open
    bind:this={triggerEl}
    {disabled}
    {title}
    aria-label={ariaLabel}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={toggle}
  >
    {#if icon}
      <Codicon name={icon} size={11} />
    {/if}
    <span class="pill-label">{selectedLabel}</span>
    <Codicon name="chevron-down" size={10} class="chevron" />
  </button>
</div>

{#if open}
  <div
    class="pill-menu animate-slide-up-subtle"
    style={menuStyle}
    role="listbox"
    bind:this={menuEl}
    use:portal
    onpointerdown={(e) => e.stopPropagation()}
  >
    {#each items as opt (opt.value)}
      <button
        type="button"
        class="pill-menu-item"
        class:selected={opt.value === value}
        role="option"
        aria-selected={opt.value === value}
        onclick={() => select(opt.value)}
      >
        <span class="pill-menu-label">{opt.label}</span>
        {#if opt.value === value}
          <span class="pill-menu-check"><Codicon name="check" size={12} /></span>
        {/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  .pill-dropdown {
    position: relative;
    flex-shrink: 0;
    min-width: 0;
  }

  .pill-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    width: 100%;
    padding: 0 22px 0 7px;
    border: 1px solid var(--wb-border);
    border-radius: 4px;
    background: color-mix(in srgb, var(--wb-input-background, #3c3c3c) 55%, var(--wb-editor-background));
    color: var(--wb-sidebar-foreground);
    font-size: 11.5px;
    font-weight: 500;
    font-family: inherit;
    cursor: pointer;
    position: relative;
    min-width: 0;
    transition: background 0.12s, border-color 0.12s;
  }

  .pill-dropdown.rounded .pill-trigger {
    border-radius: 14px;
  }

  .pill-trigger:hover:not(:disabled) {
    background: var(--wb-list-hover-background);
  }

  .pill-trigger.open {
    border-color: color-mix(in srgb, var(--wb-accent) 45%, var(--wb-border));
    background: var(--wb-list-hover-background);
  }

  .pill-trigger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .pill-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--wb-editor-foreground);
  }

  .pill-trigger :global(.chevron) {
    position: absolute;
    right: 7px;
    pointer-events: none;
    opacity: 0.45;
  }

  .pill-menu {
    box-sizing: border-box;
    padding: 4px;
    border: 1px solid var(--wb-border, var(--color-border));
    border-radius: 6px;
    background: var(--wb-menu-background, var(--wb-editor-background, #1e1e1e));
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
    max-height: min(280px, 50vh);
    overflow-y: auto;
  }

  .pill-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 10px;
    border: none;
    background: transparent;
    color: var(--wb-editor-foreground, #cccccc);
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    border-radius: 4px;
    transition: background 0.1s;
  }

  .pill-menu-item:hover,
  .pill-menu-item.selected {
    background: var(--wb-list-hover-background, rgba(255, 255, 255, 0.08));
  }

  .pill-menu-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pill-menu-check {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--wb-accent);
  }
</style>
