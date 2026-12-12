/**
 * Mermaid Diagram Renderer — main-document UMD path.
 *
 * Loads vendor/mermaid.min.js in the app document (not about:blank iframe) so
 * WebView2 / asset:// resolves diagram assets identically to http dev preview.
 */

import { getLogger, errorFields } from '@nexus-note/logger';

const log = getLogger('MermaidHost');
import { renderCache } from '@nexus-note/cache';
import { sanitizeMermaidSvg } from '@nexus-note/sanitize';
import {
  buildMermaidRenderConfig,
  mermaidDomRenderId,
  mermaidRenderCacheKey,
  resolveMermaidTheme,
  type MermaidThemeName,
} from '@nexus-note/mermaid-worker/config';
import { disposeMermaidWorker } from '@nexus-note/mermaid-worker/client';

// Mermaid UMD bundle in the app document — avoids Vite ESM pre-bundle breakage.
interface MermaidAPI {
  initialize(config: Record<string, unknown>): void;
  render(id: string, code: string, container?: HTMLElement): Promise<{ svg: string }>;
}

/** Resolve vendor script URL for http preview and Tauri asset:// alike. */
export function resolveMermaidVendorUrl(): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const pageHref =
    typeof document !== 'undefined' && document.baseURI
      ? document.baseURI
      : typeof window !== 'undefined'
        ? window.location.href
        : normalizedBase;
  return new URL(`${normalizedBase}vendor/mermaid.min.js`, pageHref).href;
}

let _mermaid: MermaidAPI | null = null;
let mermaidLoadPromise: Promise<MermaidAPI> | null = null;

async function getMermaid(): Promise<MermaidAPI> {
  if (_mermaid) return _mermaid;
  if (!mermaidLoadPromise) {
    mermaidLoadPromise = loadMermaidScript();
  }
  try {
    _mermaid = await mermaidLoadPromise;
    return _mermaid;
  } catch (err) {
    mermaidLoadPromise = null;
    const error = err instanceof Error ? err : new Error(String(err));
    log.error('Failed to load Mermaid module', {
      error: error.message,
      url: resolveMermaidVendorUrl(),
    });
    throw error;
  }
}

function loadMermaidScript(): Promise<MermaidAPI> {
  const win = window as Window & { mermaid?: MermaidAPI };
  if (win.mermaid) {
    return Promise.resolve(win.mermaid);
  }

  const scriptUrl = resolveMermaidVendorUrl();

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => {
      const mermaid = (window as Window & { mermaid?: MermaidAPI }).mermaid;
      if (!mermaid) {
        reject(new Error(`Mermaid global missing after loading ${scriptUrl}`));
        return;
      }
      resolve(mermaid);
    };
    script.onerror = () => {
      reject(new Error(`Failed to load Mermaid script: ${scriptUrl}`));
    };
    (document.head ?? document.documentElement).appendChild(script);
  });
}

// ── Hidden off-screen mount (main document) ───────────────────────

let hostMount: HTMLDivElement | null = null;

function getHost(): HTMLElement {
  if (!hostMount) {
    hostMount = document.createElement('div');
    hostMount.id = 'md-mermaid-host';
    hostMount.style.cssText =
      'position:absolute;left:-99999px;top:0;width:1200px;height:800px;' +
      'pointer-events:none;visibility:hidden;overflow:hidden;';
    document.body.appendChild(hostMount);
  }

  let mountEl = hostMount.querySelector('#mermaid-mount') as HTMLDivElement | null;
  if (!mountEl) {
    mountEl = document.createElement('div');
    mountEl.id = 'mermaid-mount';
    hostMount.appendChild(mountEl);
  }

  return mountEl;
}

// ── Configuration ────────────────────────────────────────────────

let mermaidInitialized = false;
let currentMermaidTheme: MermaidThemeName = 'default';

/** Map from scheme/theme IDs to mermaid theme names. */
const themeIdToMermaidTheme: Record<string, MermaidThemeName> = {
  light: 'default',
  dark: 'dark',
};

/**
 * Set the Mermaid theme. Re-initializes mermaid with the new theme.
 * Call this when the editor theme changes.
 */
export function setMermaidTheme(themeId: string): void {
  const mappedTheme = themeIdToMermaidTheme[themeId] ?? resolveMermaidTheme(themeId);

  if (mappedTheme !== currentMermaidTheme) {
    currentMermaidTheme = mappedTheme;
    mermaidInitialized = false;
    renderCache.invalidateDomain('mermaid');
    log.info('Mermaid theme updated', {
      editorThemeId: themeId,
      mermaidTheme: currentMermaidTheme,
    });
  }
}

/**
 * Get the current Mermaid theme.
 */
export function getMermaidTheme(): string {
  return currentMermaidTheme;
}

async function initMermaid(): Promise<void> {
  if (mermaidInitialized) return;

  const mermaid = await getMermaid();
  mermaid.initialize(buildMermaidRenderConfig(currentMermaidTheme) as Record<string, unknown>);

  mermaidInitialized = true;
}

/** Reject SVG missing embedded theme CSS (worker / broken iframe output). */
function isHealthyMermaidSvg(svg: string): boolean {
  if (!svg || svg.includes('mermaid-error')) return true;
  return svg.includes('<style') || /\bfill\s*=\s*["']#[0-9a-f]{3,8}/i.test(svg);
}

function finalizeMermaidSvg(svg: string, cacheKey: string): string {
  const safeSvg = sanitizeMermaidSvg(svg);
  if (!isHealthyMermaidSvg(safeSvg)) {
    throw new Error('Mermaid produced style-less SVG (refusing to cache)');
  }
  renderCache.set('mermaid', cacheKey, safeSvg);
  return safeSvg;
}

// ── Job queue ────────────────────────────────────────────────────

interface MermaidJob {
  code: string;
  contentHash: string;
  cacheKey: string;
  resolve: (svg: string) => void;
  reject: (error: Error) => void;
}

const queue: MermaidJob[] = [];
let schedulerRunning = false;

// Debounce map: same hash → cancel previous, only render latest
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const debounceWaiters = new Map<
  string,
  { resolve: (svg: string) => void; reject: (error: Error) => void }
>();
const pendingPromises = new Map<string, Promise<string>>();

/**
 * Schedule a Mermaid diagram for rendering via the iframe UMD path only.
 *
 * Do not race the Vite-bundled worker here — it can return style-less SVG
 * (black rectangles) and win the debounced iframe render in release builds.
 */
export function scheduleRender(
  code: string,
  hash: string,
  options?: { debounceMs?: number },
): Promise<string> {
  const cacheKey = mermaidRenderCacheKey(hash);
  const cached = renderCache.get('mermaid', cacheKey);
  if (cached && isHealthyMermaidSvg(cached)) {
    return Promise.resolve(cached);
  }

  const existingPromise = pendingPromises.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = new Promise<string>((resolve, reject) => {
    scheduleMermaidRender(code, hash, cacheKey, options, resolve, reject);
  }).finally(() => {
    pendingPromises.delete(cacheKey);
  });

  pendingPromises.set(cacheKey, promise);
  return promise;
}

/**
 * Iframe-based rendering with per-diagram debounce + requestIdleCallback queue.
 */
function scheduleMermaidRender(
  code: string,
  contentHash: string,
  cacheKey: string,
  options?: { debounceMs?: number },
  resolve?: (svg: string) => void,
  reject?: (err: Error) => void,
): void {
  if (!resolve || !reject) return;

  const existingTimer = debounceTimers.get(cacheKey);
  if (existingTimer) {
    clearTimeout(existingTimer);
    const superseded = debounceWaiters.get(cacheKey);
    if (superseded) {
      superseded.reject(new Error('Mermaid render superseded by newer request'));
      debounceWaiters.delete(cacheKey);
    }
  }

  debounceWaiters.set(cacheKey, { resolve, reject });

  const debounceMs = options?.debounceMs ?? 300;
  const timer = setTimeout(() => {
    debounceTimers.delete(cacheKey);
    const waiter = debounceWaiters.get(cacheKey);
    debounceWaiters.delete(cacheKey);
    if (!waiter) return;
    queue.push({
      code,
      contentHash,
      cacheKey,
      resolve: waiter.resolve,
      reject: waiter.reject,
    });
    runScheduler();
  }, debounceMs);

  debounceTimers.set(cacheKey, timer);
}

function runScheduler(): void {
  if (schedulerRunning) return;
  schedulerRunning = true;
  scheduleLoop();
}

async function scheduleLoop(): Promise<void> {
  // Use requestIdleCallback with a fallback to setTimeout
  const scheduleNext =
    typeof requestIdleCallback !== 'undefined'
      ? (cb: () => void) => requestIdleCallback(cb, { timeout: 1000 })
      : (cb: () => void) => setTimeout(cb, 50);

  await new Promise<void>((res) => scheduleNext(res));

  while (queue.length > 0) {
    const job = queue.shift()!;

    try {
      // Double-check cache (might have been rendered by another queued job)
      const cached = renderCache.get('mermaid', job.cacheKey);
      if (cached && isHealthyMermaidSvg(cached)) {
        job.resolve(cached);
        continue;
      }

      await initMermaid();
      const mermaid = await getMermaid();

      const host = getHost();
      const container = document.createElement('div');
      container.style.cssText = 'width:1200px;';
      host.appendChild(container);

      const id = mermaidDomRenderId(job.contentHash);
      const { svg } = await mermaid.render(id, job.code, container);

      host.removeChild(container);

      const safeSvg = finalizeMermaidSvg(svg, job.cacheKey);
      job.resolve(safeSvg);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      job.reject(error);
    }

    // Yield to the main thread between renders
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  schedulerRunning = false;
}

/**
 * Force-render all queued jobs immediately (skips debounce).
 */
export async function flushQueue(): Promise<void> {
  for (const timer of debounceTimers.values()) {
    clearTimeout(timer);
  }
  debounceTimers.clear();
  for (const [, waiter] of debounceWaiters) {
    waiter.reject(new Error('Mermaid queue flushed'));
  }
  debounceWaiters.clear();
  // Run scheduler synchronously
  schedulerRunning = false;
  await new Promise<void>((resolve) => {
    // Move all work to next tick
    setTimeout(async () => {
      while (queue.length > 0) {
        const job = queue.shift()!;
        try {
          await initMermaid();
          const mermaid = await getMermaid();
          const host = getHost();
          const container = document.createElement('div');
          container.style.cssText = 'width:1200px;';
          host.appendChild(container);
          const { svg } = await mermaid.render(mermaidDomRenderId(job.contentHash), job.code, container);
          host.removeChild(container);
          const safeSvg = finalizeMermaidSvg(svg, job.cacheKey);
          job.resolve(safeSvg);
        } catch (err) {
          job.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
      resolve();
    }, 0);
  });
}

/**
 * Initialize the mermaid host (call once on app startup).
 */
export function initMermaidHost(): void {
  getHost();
  void getMermaid().catch((err) => {
    log.error('Mermaid preload failed', { url: resolveMermaidVendorUrl(), ...errorFields(err) });
  });
}

/**
 * Dispose: clean up worker, hidden DOM host, and cancel pending jobs.
 */
export function disposeMermaidHost(): void {
  // Dispose the mermaid worker singleton
  disposeMermaidWorker();

  _mermaid = null;
  mermaidLoadPromise = null;
  mermaidInitialized = false;

  if (hostMount?.parentNode) {
    hostMount.parentNode.removeChild(hostMount);
    hostMount = null;
  }
  for (const timer of debounceTimers.values()) {
    clearTimeout(timer);
  }
  debounceTimers.clear();
  for (const [, waiter] of debounceWaiters) {
    waiter.reject(new Error('Mermaid host disposed'));
  }
  debounceWaiters.clear();
  pendingPromises.clear();
  queue.length = 0;
  schedulerRunning = false;
}
