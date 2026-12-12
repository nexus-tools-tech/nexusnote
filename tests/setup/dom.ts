/**
 * Test setup — DOM environment for security and widget tests.
 *
 * Creates a single JSDOM instance and patches global objects so that
 * DOMPurify, CodeMirror, and other browser-only modules work in Vitest.
 */

import { JSDOM } from 'jsdom';
import { LogLevel, setLogLevel } from '@nexus-note/logger';

// Create a single jsdom instance for all tests
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});

// Set global window and document for libraries that expect a browser-like environment
const win = dom.window as unknown as Window & typeof globalThis;
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.HTMLInputElement = win.HTMLInputElement;
globalThis.MouseEvent = win.MouseEvent;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.Window = win.Window;
globalThis.Node = win.Node;
// Vue runtime-dom resolves namespaces against bare DOM constructors.
globalThis.Element = win.Element;
globalThis.SVGElement = win.SVGElement;
globalThis.Document = win.Document;

// navigator may be a getter-only property in newer Node.js — use defineProperty
try {
  globalThis.navigator = win.navigator;
} catch {
  Object.defineProperty(globalThis, 'navigator', {
    value: win.navigator,
    writable: true,
    configurable: true,
  });
}

globalThis.getComputedStyle = win.getComputedStyle.bind(win);
globalThis.self = win as unknown as typeof globalThis;

// Milkdown's ctx timer waits on DOMContentLoaded via bare globals.
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.removeEventListener = win.removeEventListener.bind(win);
globalThis.dispatchEvent = win.dispatchEvent.bind(win);

function makeRectList(): DOMRectList {
  const rect = {
    top: 0,
    left: 0,
    bottom: 14,
    right: 100,
    width: 100,
    height: 14,
    x: 0,
    y: 0,
    toJSON() {
      return this;
    },
  };
  const list = [rect] as unknown as DOMRectList & { item: (i: number) => DOMRect | null };
  list.item = (i: number) => (i === 0 ? (rect as DOMRect) : null);
  return list;
}

const defaultClientRect = () => ({
  top: 0,
  left: 0,
  bottom: 14,
  right: 100,
  width: 100,
  height: 14,
  x: 0,
  y: 0,
  toJSON() {
    return this;
  },
});

if (typeof win.Range.prototype.getClientRects !== 'function') {
  win.Range.prototype.getClientRects = function getClientRects() {
    return makeRectList();
  };
}

if (typeof win.Range.prototype.getBoundingClientRect !== 'function') {
  win.Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return defaultClientRect() as DOMRect;
  };
}

if (typeof win.Element.prototype.getClientRects !== 'function') {
  win.Element.prototype.getClientRects = function getClientRects() {
    return makeRectList();
  };
}

if (typeof win.requestAnimationFrame !== 'function') {
  win.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 0) as unknown as number;
  win.cancelAnimationFrame = (id: number) => clearTimeout(id);
}
// Always mirror onto the bare Node globals: Milkdown/ProseMirror call
// `requestAnimationFrame(...)` without a `window.` qualifier.
globalThis.requestAnimationFrame =
  win.requestAnimationFrame.bind(win) as typeof requestAnimationFrame;
globalThis.cancelAnimationFrame =
  win.cancelAnimationFrame.bind(win) as typeof cancelAnimationFrame;

// Initialize DOMPurify and expose globally
// eslint-disable-next-line @typescript-eslint/no-var-requires
const DOMPurify = require('dompurify');
const purify = DOMPurify(win);
globalThis.DOMPurify = purify;

// ── Browser observers/APIs Milkdown + ProseMirror touch at mount ──────
if (typeof globalThis.ResizeObserver === 'undefined') {
  class NoopResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver =
    (win as unknown as Record<string, unknown>).ResizeObserver as typeof ResizeObserver ??
    (NoopResizeObserver as unknown as typeof ResizeObserver);
}
if (typeof globalThis.IntersectionObserver === 'undefined') {
  class NoopIntersectionObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  globalThis.IntersectionObserver =
    (win as unknown as Record<string, unknown>).IntersectionObserver as typeof IntersectionObserver ??
    (NoopIntersectionObserver as unknown as typeof IntersectionObserver);
}
if (typeof globalThis.MutationObserver === 'undefined' && typeof win.MutationObserver === 'function') {
  globalThis.MutationObserver = win.MutationObserver;
}
if (typeof globalThis.matchMedia === 'undefined') {
  const matchMediaStub = (): MediaQueryList =>
    ({
      matches: false,
      media: '',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  globalThis.matchMedia = matchMediaStub;
  try {
    (win as unknown as Record<string, unknown>).matchMedia ??= matchMediaStub;
  } catch {
    /* ignore */
  }
}
if (
  typeof win.Element !== 'undefined' &&
  typeof win.Element.prototype.scrollIntoView !== 'function'
) {
  win.Element.prototype.scrollIntoView = function scrollIntoView(): void {};
}

// Svelte 5 rune stubs for Node-based test environment
if (typeof (globalThis as unknown as { $state?: unknown }).$state === 'undefined') {
  (globalThis as unknown as { $state: <T>(v: T) => T }).$state = <T>(v: T): T => v;
}
if (typeof (globalThis as unknown as { $derived?: unknown }).$derived === 'undefined') {
  const derivedStub = Object.assign(<T>(v: T): T => v, {
    by: <T>(fn: () => T): T => fn(),
  });
  (globalThis as unknown as { $derived: typeof derivedStub }).$derived = derivedStub;
}

// Keep test output readable — real failures still surface at ERROR.
setLogLevel(LogLevel.ERROR, { fileLevel: LogLevel.ERROR });

export { dom, purify };
