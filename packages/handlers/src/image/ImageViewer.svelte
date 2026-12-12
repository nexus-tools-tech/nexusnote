<script lang="ts">
  import { onMount } from 'svelte';
  import { convertFileSrc } from '@tauri-apps/api/core';
  import type { TabState } from '@nexus-note/document-core';
  import { getHandlerRuntime } from '../runtime.js';
  import { t } from '@nexus-note/i18n';
  import { getLogger, errorFields, journalInfo } from '@nexus-note/logger';
  import TextViewer from '../text/TextViewer.svelte';

  const log = getLogger('ImageViewer');

  interface Props {
    tab: TabState | null;
  }

  let { tab }: Props = $props();
  const rt = getHandlerRuntime();

  const isSvg = $derived(
    !!tab &&
      tab.kind.family === 'binary' &&
      tab.kind.subtype === 'image' &&
      (tab.kind.mime === 'image/svg+xml' || tab.fileName.toLowerCase().endsWith('.svg')),
  );

  let useOriginal = $state(false);
  let svgSourceMode = $state(false);
  let svgSource = $state('');
  let thumbSrc = $state('');
  let originalSrc = $state('');
  let zoom = $state(1);
  let panX = $state(0);
  let panY = $state(0);
  let dragging = $state(false);
  let lastX = 0;
  let lastY = 0;

  const displaySrc = $derived(useOriginal && originalSrc ? originalSrc : thumbSrc);

  const svgTextTab = $derived.by((): TabState | null => {
    if (!tab || !isSvg || !svgSourceMode || !svgSource) return null;
    return {
      ...tab,
      kind: { family: 'text', subtype: 'code', language: 'xml' },
      editable: false,
      text: svgSource,
    };
  });

  onMount(async () => {
    if (!tab) return;
    useOriginal = tab.viewerState?.useOriginalImage ?? false;
    svgSourceMode = tab.viewerState?.svgSourceMode ?? false;
    zoom = tab.viewerState?.zoom ?? 1;
    if (!tab.path) return;
    journalInfo('image.open', { path: tab.path, fileName: tab.fileName, isSvg });
    originalSrc = convertFileSrc(tab.path);
    try {
      const thumb = await rt.invoke<{ cachePath: string }>('get_image_thumbnail', {
        path: tab.path,
        maxEdge: 2048,
      });
      thumbSrc = convertFileSrc(thumb.cachePath);
      log.debug('Image thumbnail loaded', { path: tab.path });
    } catch (e) {
      log.warn('Failed to load image thumbnail, using original', {
        path: tab.path,
        ...errorFields(e),
      });
      thumbSrc = originalSrc;
      useOriginal = true;
    }
    if (isSvg) {
      try {
        svgSource = await rt.invoke<string>('extract_document_text', { path: tab.path });
      } catch (e) {
        log.warn('Failed to extract SVG source text', { path: tab.path, ...errorFields(e) });
        svgSource = '';
      }
    }
  });

  function toggleOriginal() {
    if (!tab) return;
    useOriginal = !useOriginal;
    rt.updateViewerState(tab.id, { useOriginalImage: useOriginal, zoom, svgSourceMode });
  }

  function toggleSvgSource() {
    if (!tab) return;
    svgSourceMode = !svgSourceMode;
    rt.updateViewerState(tab.id, { svgSourceMode, zoom, useOriginalImage: useOriginal });
  }

  function onDblClick() {
    if (!tab) return;
    useOriginal = true;
    rt.updateViewerState(tab.id, { useOriginalImage: true, zoom: Math.max(zoom, 1) });
  }

  function onWheel(e: WheelEvent) {
    if (!tab) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    zoom = Math.min(8, Math.max(0.1, zoom + delta));
    rt.updateViewerState(tab.id, { zoom, useOriginalImage: useOriginal, svgSourceMode });
    if (zoom >= 1) useOriginal = true;
  }

  function onPointerDown(e: PointerEvent) {
    if (svgSourceMode) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    panX += e.clientX - lastX;
    panY += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
  }

  function onPointerUp(e: PointerEvent) {
    dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  }
</script>

{#if !tab}
  <div class="image-viewer empty"></div>
{:else}
<div class="image-viewer">
  <div class="toolbar">
    <button type="button" onclick={toggleOriginal}>
      {useOriginal ? t('image.thumbnail') : t('image.original')}
    </button>
    {#if isSvg}
      <button type="button" onclick={toggleSvgSource}>
        {svgSourceMode ? t('image.preview') : t('image.source')}
      </button>
    {/if}
    <span>{Math.round(zoom * 100)}%</span>
    {#if tab.meta?.width}
      <span class="meta">{tab.meta.width} × {tab.meta.height}</span>
    {/if}
  </div>
  {#if svgTextTab}
    <TextViewer tab={svgTextTab} readOnly={true} />
  {:else}
    <div
      class="canvas"
      onwheel={onWheel}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      ondblclick={onDblClick}
    >
      {#if displaySrc}
        <img
          src={displaySrc}
          alt={tab.fileName}
          style="transform: translate({panX}px, {panY}px) scale({zoom});"
          draggable="false"
        />
      {/if}
    </div>
  {/if}
</div>
{/if}

<style>
  .image-viewer.empty {
    flex: 1;
    min-height: 0;
  }

  .image-viewer {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .toolbar {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border, #333);
  }

  .meta {
    color: var(--text-muted, #888);
    font-size: 12px;
  }

  .canvas {
    flex: 1;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-canvas, #1e1e1e);
    cursor: grab;
  }

  .canvas:active {
    cursor: grabbing;
  }

  .canvas img {
    max-width: 90%;
    max-height: 90%;
    object-fit: contain;
    transform-origin: center center;
    user-select: none;
  }
</style>
