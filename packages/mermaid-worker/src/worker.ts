/**
 * Mermaid Render Worker — offloads mermaid library loading and diagram rendering
 * from the main thread to a dedicated Web Worker.
 *
 * Architecture (request/response over worker messages, mirrored by
 * mermaid-worker/client.ts):
 *  - Worker loads the ~500KB mermaid library once, keeping parse/compile cost
 *    off the main thread.
 *  - A minimal DOM shim provides the small subset of DOM APIs that mermaid
 *    uses internally (createElement, setAttribute, appendChild, etc.).
 *  - For diagrams that need real layout measurement (Gantt, pie charts),
 *    the worker returns a retryable=false error and the main thread falls
 *    back to the iframe-based mermaid-host renderer.
 *
 * Supported diagram types in worker mode (no real DOM needed):
 *  - Flowchart, Sequence, Class, State, ER, C4, Git, Mindmap, Timeline,
 *    Sankey, XY Chart, Block, Packet, Radar, Requirement, Architecture
 *
 * Fallback-to-iframe diagram types (need real DOM measurement):
 *  - Gantt, Pie, QuadrantChart, Journey
 */

import type {
  MermaidWorkerRequest,
  MermaidWorkerResponse,
  MermaidRenderRequest,
  MermaidThemeRequest,
  MermaidHealthRequest,
} from './protocol';
import { buildMermaidConfig, resolveMermaidTheme, type MermaidThemeName } from './config';
import { installWorkerErrorHooks, workerLog } from '@nexus-note/logger/worker';

installWorkerErrorHooks('Worker:Mermaid');

// ── Minimal DOM shim for Web Worker context ────────────────────────
//
// Mermaid v11 uses a subset of DOM APIs during render(). This shim provides
// just enough to construct SVG elements and produce a valid output string.
// getBoundingClientRect() returns a fixed 800×600 box — sufficient for
// layout-diagram types; diagram types that need real measurement (Gantt, Pie)
// should fall back to the main-thread iframe renderer.
//
// The shim is installed BEFORE mermaid is imported so its module-level
// references to `document` resolve to our shim.

interface VirtualElement {
  tagName: string;
  nodeType: number;
  attributes: Record<string, string>;
  children: VirtualElement[];
  innerHTML: string;
  textContent: string;
  style: Record<string, string>;
  classList: { value: string };
  parentNode: VirtualElement | null;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  appendChild(child: VirtualElement): VirtualElement;
  removeChild(child: VirtualElement): VirtualElement;
  insertBefore(child: VirtualElement, ref: VirtualElement | null): VirtualElement;
  cloneNode(deep?: boolean): VirtualElement;
  getBoundingClientRect(): DOMRectShim;
  getElementsByTagName(tag: string): VirtualElement[];
  getElementsByClassName(className: string): VirtualElement[];
  querySelector(selector: string): VirtualElement | null;
  querySelectorAll(selector: string): VirtualElement[];
  addEventListener(): void;
  removeEventListener(): void;
  setAttributeNS(_ns: string, name: string, value: string): void;
  ownerDocument: VirtualDocument | null;
}

interface DOMRectShim {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface VirtualDocument {
  createElement(tag: string): VirtualElement;
  createElementNS(_ns: string, tag: string): VirtualElement;
  createTextNode(text: string): VirtualElement;
  body: VirtualElement;
  documentElement: VirtualElement;
  head: VirtualElement;
  querySelector(selector: string): VirtualElement | null;
  querySelectorAll(selector: string): VirtualElement[];
  getElementById(id: string): VirtualElement | null;
  getElementsByTagName(tag: string): VirtualElement[];
}

function createVirtualElement(tag: string): VirtualElement {
  const el: VirtualElement = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    attributes: {},
    children: [],
    innerHTML: '',
    textContent: '',
    style: {},
    classList: { value: '' },
    parentNode: null,
    ownerDocument: null,

    setAttribute(name: string, value: string): void {
      this.attributes[name] = value;
      if (name === 'class') this.classList.value = value;
      if (name === 'style') {
        // Parse inline style into style object
        for (const decl of value.split(';')) {
          const colon = decl.indexOf(':');
          if (colon > 0) {
            const prop = decl.slice(0, colon).trim();
            const val = decl.slice(colon + 1).trim();
            this.style[prop] = val;
          }
        }
      }
      if (name === 'id') (this as any).id = value;
    },

    getAttribute(name: string): string | null {
      return this.attributes[name] ?? null;
    },

    removeAttribute(name: string): void {
      delete this.attributes[name];
    },

    appendChild(child: VirtualElement): VirtualElement {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument;
      this.children.push(child);
      return child;
    },

    removeChild(child: VirtualElement): VirtualElement {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },

    insertBefore(child: VirtualElement, ref: VirtualElement | null): VirtualElement {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument;
      if (ref) {
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
      } else {
        this.children.push(child);
      }
      return child;
    },

    cloneNode(deep?: boolean): VirtualElement {
      const clone = createVirtualElement(this.tagName);
      clone.attributes = { ...this.attributes };
      clone.innerHTML = this.innerHTML;
      clone.textContent = this.textContent;
      if (deep) {
        clone.children = this.children.map((c) => c.cloneNode(true));
        clone.children.forEach((c) => {
          c.parentNode = clone;
        });
      }
      return clone;
    },

    getBoundingClientRect(): DOMRectShim {
      return { x: 0, y: 0, width: 800, height: 600, top: 0, right: 800, bottom: 600, left: 0 };
    },

    getElementsByTagName(tag: string): VirtualElement[] {
      const upper = tag.toUpperCase();
      const results: VirtualElement[] = [];
      if (this.tagName === upper) results.push(this);
      for (const child of this.children) {
        results.push(...child.getElementsByTagName(upper));
      }
      return results;
    },

    getElementsByClassName(className: string): VirtualElement[] {
      const results: VirtualElement[] = [];
      if (this.classList.value.split(/\s+/).includes(className)) results.push(this);
      for (const child of this.children) {
        results.push(...child.getElementsByClassName(className));
      }
      return results;
    },

    querySelector(selector: string): VirtualElement | null {
      // Minimal: support tag and class selectors
      for (const child of this.children) {
        const tagMatch = selector.match(/^([a-zA-Z][a-zA-Z0-9]*)/);
        if (tagMatch && child.tagName === tagMatch[1].toUpperCase()) return child;
        const classMatch = selector.match(/^\.([a-zA-Z][a-zA-Z0-9-]*)/);
        if (classMatch && child.classList.value.split(/\s+/).includes(classMatch[1])) return child;
        const idMatch = selector.match(/^#([a-zA-Z][a-zA-Z0-9-]*)/);
        if (idMatch && (child as any).id === idMatch[1]) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
      return null;
    },

    querySelectorAll(selector: string): VirtualElement[] {
      const results: VirtualElement[] = [];
      for (const child of this.children) {
        const tagMatch = selector.match(/^([a-zA-Z][a-zA-Z0-9]*)/);
        if (tagMatch && child.tagName === tagMatch[1].toUpperCase()) results.push(child);
        const classMatch = selector.match(/^\.([a-zA-Z][a-zA-Z0-9-]*)/);
        if (classMatch && child.classList.value.split(/\s+/).includes(classMatch[1]))
          results.push(child);
        results.push(...child.querySelectorAll(selector));
      }
      return results;
    },

    addEventListener(): void {
      /* no-op in worker */
    },
    removeEventListener(): void {
      /* no-op in worker */
    },

    setAttributeNS(_ns: string, name: string, value: string): void {
      this.setAttribute(name, value);
    },
  };
  return el;
}

function createVirtualDocument(): VirtualDocument {
  const body = createVirtualElement('body');
  const docEl = createVirtualElement('html');
  const head = createVirtualElement('head');

  // Self-referencing: methods capture the `doc` reference after assignment.
  // Using `let` avoids the const TDZ (temporal dead zone) issue.
  // eslint-disable-next-line prefer-const
  let doc: VirtualDocument;
  doc = {
    createElement(tag: string): VirtualElement {
      const el = createVirtualElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    createElementNS(_ns: string, tag: string): VirtualElement {
      const el = createVirtualElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(text: string): VirtualElement {
      const el = createVirtualElement('#text');
      el.textContent = text;
      el.ownerDocument = doc;
      return el;
    },
    body,
    documentElement: docEl,
    head,
    querySelector(selector: string): VirtualElement | null {
      return body.querySelector(selector) || head.querySelector(selector);
    },
    querySelectorAll(selector: string): VirtualElement[] {
      return [...body.querySelectorAll(selector), ...head.querySelectorAll(selector)];
    },
    getElementById(id: string): VirtualElement | null {
      const search = (el: VirtualElement): VirtualElement | null => {
        if ((el as any).id === id) return el;
        for (const child of el.children) {
          const found = search(child);
          if (found) return found;
        }
        return null;
      };
      return search(body);
    },
    getElementsByTagName(tag: string): VirtualElement[] {
      return body.getElementsByTagName(tag);
    },
  };
  body.ownerDocument = doc;
  head.ownerDocument = doc;
  return doc;
}

// Install the shim BEFORE any mermaid code runs
const doc = createVirtualDocument();
(self as any).document = doc;
(self as any).window = self;
(self as any).navigator = { userAgent: 'MermaidWorker/1.0' };
// DOMParser stub — mermaid uses it to inject SVG into a container
(self as any).DOMParser = class {
  parseFromString(text: string, _type: string): any {
    // Simple faux-Document for innerHTML injection
    const fakeDoc = createVirtualDocument();
    const container = fakeDoc.createElement('div');
    container.innerHTML = text;
    return {
      body: container,
      documentElement: container,
      querySelector: (s: string) => container.querySelector(s),
      querySelectorAll: (s: string) => container.querySelectorAll(s),
      getElementById: (id: string) => container.querySelector(`#${id}`),
      getElementsByTagName: (t: string) => container.getElementsByTagName(t),
    };
  }
};
// XMLSerializer stub — mermaid uses it to serialize SVG to string
(self as any).XMLSerializer = class {
  serializeToString(el: VirtualElement): string {
    return serializeToXML(el);
  }
};

/** Serialize a VirtualElement tree to an XML/SVG string. */
function serializeToXML(el: VirtualElement): string {
  if (el.tagName === '#text') return escapeXml(el.textContent || '');

  const tag = el.tagName.toLowerCase();
  let attrs = '';
  for (const [name, value] of Object.entries(el.attributes)) {
    attrs += ` ${name}="${escapeXmlAttr(value)}"`;
  }

  if (el.children.length === 0 && !el.innerHTML && !el.textContent && !selfClosing(tag)) {
    return `<${tag}${attrs} />`;
  }

  let inner = '';
  if (el.innerHTML) {
    inner = el.innerHTML;
  } else if (el.textContent && el.children.length === 0) {
    inner = escapeXml(el.textContent);
  } else {
    inner = el.children.map((c) => serializeToXML(c)).join('');
  }

  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function selfClosing(tag: string): boolean {
  const sc = new Set([
    'br',
    'hr',
    'img',
    'input',
    'meta',
    'link',
    'area',
    'base',
    'col',
    'embed',
    'source',
    'track',
    'wbr',
  ]);
  return sc.has(tag);
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXmlAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ── Mermaid lazy load ─────────────────────────────────────────────

let mermaidModule: (typeof import('mermaid'))['default'] | null = null;
let mermaidInitialized = false;
let currentTheme: MermaidThemeName = 'default';

async function getMermaid(): Promise<(typeof import('mermaid'))['default']> {
  if (!mermaidModule) {
    const mod = await import('mermaid');
    mermaidModule = mod.default;
  }
  return mermaidModule;
}

async function initMermaid(theme?: string): Promise<void> {
  if (theme) currentTheme = resolveMermaidTheme(theme);
  const mermaid = await getMermaid();
  mermaid.initialize(buildMermaidConfig(currentTheme));
  mermaidInitialized = true;
}

// ── Diagram types that can work without real DOM measurement ──────
//
// These diagram types use algorithmic layout (Dagre, etc.) and do not
// depend on getBoundingClientRect() for accurate placement.
const WORKER_SAFE_DIAGRAMS = new Set([
  'flowchart',
  'graph',
  'flowchart-v2',
  'flowchart-elk',
  'sequence',
  'sequenceDiagram',
  'class',
  'classDiagram',
  'state',
  'stateDiagram',
  'stateDiagram-v2',
  'er',
  'erDiagram',
  'c4',
  'c4context',
  'c4container',
  'c4component',
  'c4dynamic',
  'c4deployment',
  'git',
  'gitGraph',
  'mindmap',
  'timeline',
  'sankey',
  'sankey-beta',
  'xy',
  'xychart',
  'xychart-beta',
  'block',
  'block-beta',
  'packet',
  'packet-beta',
  'radar',
  'requirement',
  'requirementDiagram',
  'architecture',
  'architecture-beta',
  'kanban',
]);

/** Heuristic: detect diagram type from code to decide if worker can handle it. */
function detectDiagramType(code: string): string {
  const firstLine = code.trim().split('\n')[0]?.trim().toLowerCase() || '';
  // Common patterns: "flowchart TD", "sequenceDiagram", "classDiagram", etc.
  const match = firstLine.match(/^(\w+)/);
  return match ? match[1] : '';
}

// ── Render handler ────────────────────────────────────────────────

async function handleRender(req: MermaidRenderRequest): Promise<MermaidWorkerResponse> {
  try {
    // Quick check: detect diagram type
    const diagramType = detectDiagramType(req.code);
    if (diagramType && !WORKER_SAFE_DIAGRAMS.has(diagramType)) {
      // Diagram type known to need real DOM (Gantt, Pie, Journey, QuadrantChart)
      const needsDom = new Set([
        'gantt',
        'ganttChart',
        'pie',
        'journey',
        'quadrantChart',
        'quadrant',
      ]);
      if (needsDom.has(diagramType)) {
        return {
          id: req.id,
          ok: false,
          error: `Diagram type "${diagramType}" requires DOM measurement — use iframe fallback`,
          retryable: false,
        };
      }
    }

    // Ensure mermaid is initialized with the requested theme
    if (!mermaidInitialized || (req.theme && req.theme !== currentTheme)) {
      await initMermaid(req.theme);
    }

    const mermaid = await getMermaid();

    // Generate unique ID from hash (must start with a letter for valid HTML id)
    const id = `m-${req.hash}`;

    // Attempt render without a container — mermaid v11 uses the internal
    // DOM shim (self.document) for element creation
    const result = await mermaid.render(id, req.code);

    // mermaid.render returns { svg: string } on success
    if (result?.svg) {
      return { id: req.id, ok: true, svg: result.svg };
    }

    return {
      id: req.id,
      ok: false,
      error: 'Mermaid render returned empty SVG',
      retryable: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    workerLog('warn', 'Worker:Mermaid', 'Mermaid render failed', {
      message,
      hash: req.hash,
      id: req.id,
    });
    const stack = err instanceof Error ? (err.stack ?? '') : '';

    // Detect if the error is due to missing DOM capabilities (non-retryable)
    const isDomError =
      message.includes('getBoundingClientRect') ||
      message.includes('getComputedStyle') ||
      message.includes('ownerDocument') ||
      message.includes('createElement') ||
      message.includes('appendChild') ||
      message.includes('innerHTML') ||
      message.includes('getBBox') ||
      message.includes('svg');

    return {
      id: req.id,
      ok: false,
      error: `Mermaid worker render error: ${message}`,
      retryable: !isDomError, // DOM errors → fall back to iframe, don't retry
    };
  }
}

function handleTheme(req: MermaidThemeRequest): MermaidWorkerResponse {
  currentTheme = resolveMermaidTheme(req.theme);
  mermaidInitialized = false;
  return { id: req.id, ok: true };
}

function handleHealth(_req: MermaidHealthRequest): MermaidWorkerResponse {
  return { id: _req.id, ok: true, healthy: true };
}

// ── Message handler ───────────────────────────────────────────────

self.onmessage = async (event: MessageEvent<MermaidWorkerRequest>) => {
  const req = event.data;

  let response: MermaidWorkerResponse;

  switch (req.kind) {
    case 'mermaid-render':
      response = await handleRender(req as MermaidRenderRequest);
      break;
    case 'mermaid-theme':
      response = handleTheme(req as MermaidThemeRequest);
      break;
    case 'mermaid-health':
      response = handleHealth(req as MermaidHealthRequest);
      break;
    default:
      response = {
        id: (req as MermaidWorkerRequest).id,
        ok: false,
        error: `Unknown request kind: ${(req as MermaidWorkerRequest).kind}`,
      };
  }

  self.postMessage(response);
};
