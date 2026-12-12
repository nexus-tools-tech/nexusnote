<script lang="ts">
  /**
   * Splitter — draggable divider bar for resizing adjacent panels.
   *
   * Attaches pointer events for drag. Pass the delta to your layout
   * logic via the onResize callback.
   *
   * Usage:
   *  <Splitter direction="horizontal" onResize={(delta) => { leftWidth += delta }} />
   */

  interface Props {
    /** 'horizontal' — left/right panels (default). 'vertical' — top/bottom panels. */
    direction?: 'horizontal' | 'vertical';
    /** Called on each drag frame with the pixel delta since the last frame. */
    onResize?: (delta: number) => void;
    /** Called once when dragging ends with the total drag distance. */
    onResizeEnd?: (totalDelta: number) => void;
  }

  let { direction = 'horizontal', onResize, onResizeEnd }: Props = $props();

  let dragging = $state(false);
  let totalDelta = 0;

  function handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    totalDelta = 0;
    const target = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    target.setPointerCapture?.(pointerId);

    function handlePointerMove(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return;
      const delta = direction === 'horizontal' ? ev.movementX : ev.movementY;
      totalDelta += delta;
      onResize?.(delta);
    }

    function handlePointerUp(ev?: Event): void {
      if (ev instanceof PointerEvent && ev.pointerId !== pointerId) return;
      dragging = false;
      try {
        if (target.hasPointerCapture?.(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        /* already released */
      }
      onResizeEnd?.(totalDelta);
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('blur', handlePointerUp);
    }

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('blur', handlePointerUp);
  }
</script>

<div
  class="splitter"
  class:splitter-horizontal={direction === 'horizontal'}
  class:splitter-vertical={direction === 'vertical'}
  class:splitter-dragging={dragging}
  onpointerdown={handlePointerDown}
  role="separator"
  aria-orientation={direction}
  tabindex="0"
  onkeydown={(e) => {
    const step = 10;
    if (direction === 'horizontal') {
      if (e.key === 'ArrowLeft') onResize?.(-step);
      if (e.key === 'ArrowRight') onResize?.(step);
    } else {
      if (e.key === 'ArrowUp') onResize?.(-step);
      if (e.key === 'ArrowDown') onResize?.(step);
    }
  }}
></div>

<style>
  .splitter {
    flex-shrink: 0;
    z-index: 10;
    transition: background 0.1s;
    user-select: none;
    -webkit-user-select: none;
  }

  .splitter-horizontal {
    width: 4px;
    cursor: col-resize;
    background: transparent;
  }

  .splitter-horizontal:hover,
  .splitter-horizontal.splitter-dragging {
    background: var(--wb-border);
  }

  .splitter-vertical {
    height: 4px;
    cursor: row-resize;
    background: transparent;
  }

  .splitter-vertical:hover,
  .splitter-vertical.splitter-dragging {
    background: var(--wb-border);
  }

  .splitter:focus-visible {
    outline: 2px solid var(--wb-accent);
    outline-offset: -1px;
    border-radius: 2px;
  }
</style>
