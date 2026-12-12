<script lang="ts">
  /**
   * Panel — resizable side panel with a drag handle on the inner edge.
   * Width is persisted to localStorage when `storageKey` is set.
   */

  import { t } from '@nexus-note/i18n';
  import { applyPanelDelta } from './panel-geometry.js';

  interface Props {
    width?: string;
    minWidth?: string;
    maxWidth?: string;
    resize?: 'right' | 'left';
    /** localStorage key for persisting user-adjusted width */
    storageKey?: string;
    children?: import('svelte').Snippet;
    class?: string;
  }

  let {
    width = '240px',
    minWidth = '180px',
    maxWidth = '480px',
    resize = 'right',
    storageKey,
    children,
    class: className = '',
  }: Props = $props();

  function parsePx(value: string): number {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : 240;
  }

  const minPx = parsePx(minWidth);
  const maxPx = parsePx(maxWidth);
  const defaultPx = parsePx(width);

  function loadPersistedWidth(): number {
    if (!storageKey) return defaultPx;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const n = parseInt(stored, 10);
        if (Number.isFinite(n)) return Math.min(maxPx, Math.max(minPx, n));
      }
    } catch {
      // ignore quota / private mode
    }
    return defaultPx;
  }

  function persistWidth(px: number): void {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, String(px));
    } catch {
      // ignore
    }
  }

  let widthPx = $state(loadPersistedWidth());
  let dragging = $state(false);

  function resetWidth(): void {
    widthPx = defaultPx;
    persistWidth(defaultPx);
  }

  function startResize(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    dragging = true;

    const startX = e.clientX;
    const startWidth = widthPx;
    const pointerId = e.pointerId;

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      // The handle sits on the panel's outer edge: dragging right widens a
      // right-edge panel but *narrows* a left-edge (right-side) panel.
      widthPx = applyPanelDelta(resize, startWidth, ev.clientX - startX, minPx, maxPx);
    };

    const endDrag = (ev?: PointerEvent): void => {
      if (ev && ev.pointerId !== pointerId) return;
      dragging = false;
      try {
        if (handle.hasPointerCapture(pointerId)) {
          handle.releasePointerCapture(pointerId);
        }
      } catch {
        /* already released */
      }
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', endDrag);
      handle.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('blur', endDragOnBlur);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      persistWidth(widthPx);
    };

    // Window 'blur' delivers FocusEvent (not PointerEvent) — adapt it.
    const endDragOnBlur = (): void => {
      endDrag();
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    window.addEventListener('blur', endDragOnBlur);
  }
</script>

<div
  class="panel-wrap {className}"
  class:resize-right={resize === 'right'}
  class:resize-left={resize === 'left'}
  class:dragging
>
  {#if resize === 'left'}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="resize-handle edge-left"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('panel.resizeAria')}
      onpointerdown={startResize}
      ondblclick={resetWidth}
    ></div>
  {/if}

  <div
    class="panel-body"
    class:border-right={resize === 'right'}
    class:border-left={resize === 'left'}
    style="
      width: {widthPx}px;
      min-width: {minPx}px;
      max-width: {maxPx}px;
      background: var(--wb-sidebar-background);
      color: var(--wb-sidebar-foreground);
    "
  >
    {@render children?.()}
  </div>

  {#if resize === 'right'}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="resize-handle edge-right"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('panel.resizeAria')}
      onpointerdown={startResize}
      ondblclick={resetWidth}
    ></div>
  {/if}
</div>

<style>
  .panel-wrap {
    display: flex;
    flex-direction: row;
    height: 100%;
    flex-shrink: 0;
    align-items: stretch;
    position: relative;
    z-index: 8;
  }

  .panel-body {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    flex-shrink: 0;
  }

  .panel-body.border-right {
    border-right: 1px solid var(--wb-border);
  }

  .panel-body.border-left {
    border-left: 1px solid var(--wb-border);
  }

  .resize-handle {
    flex-shrink: 0;
    cursor: col-resize;
    background: transparent;
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    z-index: 20;
    touch-action: none;
    transition: background 0.12s ease;
  }

  .resize-handle.edge-left {
    left: -3px;
  }

  .resize-handle.edge-right {
    right: -3px;
  }

  .resize-handle::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 1px;
    transform: translateX(-50%);
    background: transparent;
    transition: background 0.12s ease, box-shadow 0.12s ease;
  }

  .resize-handle:hover::after,
  .panel-wrap.dragging .resize-handle::after {
    background: color-mix(in srgb, var(--wb-focus-border, #007fd4) 85%, transparent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--wb-focus-border, #007fd4) 25%, transparent);
  }

  .resize-handle:hover,
  .panel-wrap.dragging .resize-handle {
    background: transparent;
  }

  .panel-wrap.dragging {
    cursor: col-resize;
  }
</style>
