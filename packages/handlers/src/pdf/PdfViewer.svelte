<script lang="ts">
  import { tick } from 'svelte';
  import { convertFileSrc } from '@tauri-apps/api/core';
  import type { TabState } from '@nexus-note/document-core';
  import { formatIpcError } from '@nexus-note/ipc';
  import { journalInfo, journalError, errorFields } from '@nexus-note/logger';
  import { t } from '@nexus-note/i18n';
  import { getHandlerRuntime } from '../runtime.js';
  import { computeFitWidthZoom } from './pdfZoom.js';

  interface Props {
    tab: TabState | null;
  }

  let { tab }: Props = $props();
  const rt = getHandlerRuntime();

  const pageCount = $derived(tab?.meta?.pageCount ?? 0);
  let zoom = $state(1);
  let scrollEl: HTMLDivElement | undefined = $state();
  let scrollTop = $state(0);
  let basePageWidth = $state(0);
  let basePageHeight = $state(0);
  let loadingPages = $state(new Set<number>());
  let failedPages = $state(new Set<number>());
  let pageCache = $state(new Map<number, { src: string; width: number; height: number }>());
  let fatalError = $state('');
  let bootstrapKey = $state('');
  let lastSyncedPage = $state(-1);
  let resizeReady = $state(false);
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;

  const dpi = 150;
  const pageGap = 16;
  const horizontalMargin = 48;

  const scaledPageWidth = $derived(basePageWidth > 0 ? basePageWidth * zoom : 0);
  const scaledPageHeight = $derived(
    basePageHeight > 0 ? basePageHeight * zoom + pageGap : 900 * zoom + pageGap,
  );

  const totalScrollHeight = $derived(Math.max(scaledPageHeight * pageCount, 0));

  const scrollContentMinWidth = $derived.by(() => {
    const viewport = scrollEl?.clientWidth ?? 0;
    if (scaledPageWidth > 0) {
      return Math.max(viewport, scaledPageWidth + horizontalMargin);
    }
    return viewport || undefined;
  });

  const visibleRange = $derived.by(() => {
    if (!scrollEl || pageCount === 0 || scaledPageHeight <= 0) return { start: 0, end: 0 };
    const h = scaledPageHeight;
    const start = Math.max(0, Math.floor(scrollTop / h) - 1);
    const end = Math.min(pageCount - 1, Math.ceil((scrollTop + scrollEl.clientHeight) / h) + 1);
    return { start, end };
  });

  const visiblePages = $derived.by(() => {
    const { start, end } = visibleRange;
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });

  function resetViewerState(): void {
    pageCache = new Map();
    loadingPages = new Set();
    failedPages = new Set();
    fatalError = '';
    basePageWidth = 0;
    basePageHeight = 0;
    scrollTop = 0;
    resizeReady = false;
    lastSyncedPage = -1;
  }

  function pageDimensions(page: number): { width: number; height: number } {
    const cached = pageCache.get(page);
    return {
      width: (cached?.width ?? basePageWidth) * zoom,
      height: (cached?.height ?? basePageHeight) * zoom,
    };
  }

  async function renderPage(page: number, prefetchOnly = false): Promise<void> {
    const current = tab;
    if (!current?.path || page < 0 || page >= pageCount) return;
    if (fatalError) return;
    if (pageCache.has(page) || loadingPages.has(page) || failedPages.has(page)) return;

    loadingPages = new Set([...loadingPages, page]);
    try {
      const result = await rt.invoke<{ cachePath: string; width: number; height: number }>(
        'render_pdf_page',
        { path: current.path, page, dpi },
      );
      if (!tab || tab.id !== current.id) return;
      const entry = {
        src: convertFileSrc(result.cachePath),
        width: result.width,
        height: result.height,
      };
      pageCache = new Map(pageCache).set(page, entry);
      const firstPage = basePageWidth === 0;
      if (firstPage) {
        basePageWidth = result.width;
        basePageHeight = result.height;
      }
      if (!prefetchOnly && tab.viewerState?.page !== page) {
        rt.updateViewerState(tab.id, { page, zoom });
        lastSyncedPage = page;
      }
      const neighbors = [page - 2, page - 1, page + 1, page + 2].filter(
        (n) => n >= 0 && n < pageCount,
      );
      for (const p of neighbors) {
        void renderPage(p, true);
      }
    } catch (e) {
      const message = formatIpcError(e);
      failedPages = new Set([...failedPages, page]);
      if (!prefetchOnly) {
        fatalError = message;
      }
      journalError('handler.pdf.render_failed', {
        page,
        path: current.path,
        ...errorFields(e),
      });
    } finally {
      const next = new Set(loadingPages);
      next.delete(page);
      loadingPages = next;
    }
  }

  function onScroll() {
    if (!scrollEl || !tab || fatalError || scaledPageHeight <= 0) return;
    scrollTop = scrollEl.scrollTop;
    const current = Math.min(pageCount - 1, Math.max(0, Math.round(scrollTop / scaledPageHeight)));
    if (tab.viewerState?.page !== current) {
      lastSyncedPage = current;
      rt.updateViewerState(tab.id, { page: current, zoom, scrollY: scrollTop });
    }
  }

  function goToPage(page: number) {
    if (!scrollEl || !tab || pageCount === 0 || fatalError || scaledPageHeight <= 0) return;
    const clamped = Math.min(pageCount - 1, Math.max(0, page));
    scrollEl.scrollTop = clamped * scaledPageHeight;
    scrollTop = scrollEl.scrollTop;
    lastSyncedPage = clamped;
    rt.updateViewerState(tab.id, { page: clamped, zoom, scrollY: scrollTop });
    void renderPage(clamped);
  }

  function setZoom(next: number) {
    zoom = Math.max(0.25, Math.min(4, next));
    if (!tab) return;
    rt.updateViewerState(tab.id, { zoom });
    const page = tab.viewerState?.page ?? 0;
    void tick().then(() => goToPage(page));
  }

  function fitWidth() {
    if (!tab || !scrollEl || basePageWidth === 0) return;
    setZoom(computeFitWidthZoom(scrollEl.clientWidth, basePageWidth, horizontalMargin));
  }

  function scheduleFitWidthOnResize(): void {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      fitWidth();
    }, 120);
  }

  function onPageImageError(page: number, src: string): void {
    const nextCache = new Map(pageCache);
    nextCache.delete(page);
    pageCache = nextCache;
    failedPages = new Set([...failedPages, page]);
    journalError('handler.pdf.image_load_failed', {
      path: tab?.path ?? undefined,
      page,
      src,
    });
    if (!fatalError) {
      fatalError = t('pdf.imageLoadFatal');
    }
  }

  async function bootstrapViewer(current: TabState): Promise<void> {
    resetViewerState();
    const savedZoom = current.viewerState?.zoom;
    zoom = savedZoom && savedZoom > 0 ? savedZoom : 1;
    const initial = current.viewerState?.page ?? 0;
    journalInfo('handler.pdf.mount', {
      path: current.path ?? undefined,
      pageCount: current.meta?.pageCount ?? 0,
    });
    await tick();
    if (!tab || tab.id !== current.id) return;
    await renderPage(initial);
    if (fatalError) return;
    await tick();
    if (!tab || tab.id !== current.id) return;
    if (savedZoom && savedZoom > 0) {
      setZoom(savedZoom);
    } else {
      fitWidth();
    }
    await tick();
    if (!tab || tab.id !== current.id) return;
    if (current.viewerState?.scrollY != null && scrollEl) {
      scrollEl.scrollTop = current.viewerState.scrollY;
      scrollTop = scrollEl.scrollTop;
    } else {
      goToPage(initial);
    }
    lastSyncedPage = initial;
  }

  $effect(() => {
    const current = tab;
    if (!current?.id) return;
    const count = current.meta?.pageCount ?? 0;
    if (count === 0) return;
    const key = `${current.id}:${count}`;
    if (bootstrapKey === key) return;
    bootstrapKey = key;
    void bootstrapViewer(current);
  });

  /** External page navigation (outline / status bar) — do not fight with scroll handler. */
  $effect(() => {
    if (!tab || !scrollEl || fatalError || scaledPageHeight <= 0) return;
    const target = tab.viewerState?.page ?? 0;
    if (target === lastSyncedPage) return;
    goToPage(target);
  });

  $effect(() => {
    if (fatalError) return;
    for (const p of visiblePages) {
      void renderPage(p, true);
    }
  });

  /** Reflow PDF to viewport when editor width changes (splitter drag / AI panel toggle). */
  $effect(() => {
    const el = scrollEl;
    if (!el) return;

    const ro = new ResizeObserver(() => {
      if (basePageWidth === 0) return;
      if (!resizeReady) {
        resizeReady = true;
        if (!tab?.viewerState?.zoom) {
          fitWidth();
        }
        return;
      }
      scheduleFitWidthOnResize();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (resizeTimer) {
        clearTimeout(resizeTimer);
        resizeTimer = null;
      }
    };
  });

  function onPageInput(e: Event) {
    const v = parseInt((e.target as HTMLInputElement).value, 10);
    if (!Number.isNaN(v) && v >= 1 && v <= pageCount) {
      goToPage(v - 1);
    }
  }
</script>

{#if !tab}
  <div class="pdf-viewer empty"></div>
{:else}
  <div class="pdf-viewer">
    <div class="toolbar">
      <input
        type="number"
        min="1"
        max={pageCount}
        value={(tab.viewerState?.page ?? 0) + 1}
        onchange={onPageInput}
      />
      <span>/ {pageCount}</span>
      <button type="button" onclick={() => setZoom(zoom - 0.25)}>−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button type="button" onclick={() => setZoom(zoom + 0.25)}>+</button>
      <button type="button" onclick={fitWidth}>{t('pdf.fitWidth')}</button>
      <span class="readonly-hint">{t('pdf.readonly')}</span>
    </div>

    <div class="page-scroll" bind:this={scrollEl} onscroll={onScroll}>
      {#if fatalError}
        <div class="status error">
          <p>{t('pdf.renderFailed')}</p>
          <pre>{fatalError}</pre>
        </div>
      {:else if pageCount === 0}
        <div class="status">{tab.meta ? t('pdf.noPages') : t('pdf.loadingMeta')}</div>
      {:else}
        <div
          class="pages-root"
          style:height="{totalScrollHeight}px"
          style:min-width="{scrollContentMinWidth ? `${scrollContentMinWidth}px` : '100%'}"
        >
          {#each visiblePages as page (page)}
            {@const cached = pageCache.get(page)}
            {@const dims = pageDimensions(page)}
            <div
              class="page-frame"
              style:top="{page * scaledPageHeight}px"
              style:height="{scaledPageHeight}px"
            >
              {#if cached}
                <img
                  src={cached.src}
                  alt={t('pdf.pageAlt', { page: page + 1 })}
                  style:width="{dims.width}px"
                  style:height="{dims.height}px"
                  draggable="false"
                  onerror={() => onPageImageError(page, cached.src)}
                />
              {:else if failedPages.has(page)}
                <div class="page-placeholder failed" style:height="{dims.height || 800}px">
                  {t('pdf.pageLoadFailed')}
                </div>
              {:else}
                <div class="page-placeholder" style:height="{dims.height || 800}px">
                  {t('pdf.loading')}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .pdf-viewer.empty {
    flex: 1;
    min-height: 0;
  }

  .pdf-viewer {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    color-scheme: light dark;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--wb-border, #3c3c3c);
    background: var(--wb-editor-background, #1e1e1e);
    color: var(--wb-editor-foreground, #cccccc);
    flex-shrink: 0;
  }

  .toolbar input {
    width: 48px;
    text-align: center;
    appearance: textfield;
    -webkit-appearance: textfield;
    background-color: var(--wb-input-background, #3c3c3c) !important;
    color: var(--wb-input-foreground, #cccccc) !important;
    border: 1px solid var(--wb-input-border, #3c3c3c);
    border-radius: 3px;
    padding: 2px 4px;
    font-family: var(--font-latin);
    font-size: 12px;
    line-height: 1.4;
  }

  .toolbar input::-webkit-inner-spin-button,
  .toolbar input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .toolbar button {
    padding: 4px 10px;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
    background-color: var(--wb-input-background, #3c3c3c);
    color: var(--wb-input-foreground, #cccccc);
    border: 1px solid var(--wb-input-border, #3c3c3c);
    border-radius: 3px;
    font-family: var(--font-latin);
    font-size: 12px;
    line-height: 1.4;
  }

  .toolbar button:hover {
    background: var(--wb-list-hover-background, #2a2d2e);
  }

  .readonly-hint {
    margin-left: auto;
    font-size: 12px;
    color: var(--wb-sidebar-foreground, #858585);
    opacity: 0.85;
  }

  .page-scroll {
    flex: 1;
    overflow: auto;
    background: var(--wb-editor-background, #1e1e1e);
  }

  .pages-root {
    position: relative;
    width: 100%;
    box-sizing: border-box;
    background: var(--wb-editor-background, #1e1e1e);
  }

  .page-frame {
    position: absolute;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    box-sizing: border-box;
    padding: 0 0 var(--pdf-page-gap, 16px);
  }

  .page-frame img {
    display: block;
    width: auto;
    height: auto;
    max-width: none;
    flex-shrink: 0;
    background: #fff;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
  }

  :global(html[data-color-scheme='dark']) .page-frame img {
    filter: invert(0.92) hue-rotate(180deg) brightness(0.95);
    background: var(--wb-editor-background, #1e1e1e);
    box-shadow: 0 2px 16px rgba(0, 0, 0, 0.55);
  }

  .page-placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    width: min(100%, 820px);
    background: var(--wb-input-background, #3c3c3c);
    color: var(--wb-sidebar-foreground, #858585);
    border: 1px dashed var(--wb-border, #3c3c3c);
    border-radius: 2px;
  }

  .page-placeholder.failed {
    color: var(--wb-error-foreground, #f48771);
    border-color: var(--wb-error-border, #be1100);
  }

  .status {
    padding: 24px;
    text-align: center;
    color: var(--wb-sidebar-foreground, #858585);
  }

  .status.error {
    color: var(--wb-error-foreground, #f48771);
    text-align: left;
    max-width: 720px;
    margin: 0 auto;
  }

  .status.error pre {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 12px;
    margin-top: 8px;
    opacity: 0.9;
  }
</style>
