/**
 * Mermaid Worker — public API
 *
 * Worker-first mermaid rendering: offloads ~500KB mermaid library and
 * diagram rendering to a Web Worker, keeping the main thread responsive.
 * Falls back to iframe-based rendering for diagram types that need real
 * DOM measurement (Gantt, Pie, Journey).
 *
 * @see docs/rendering/mermaid-rendering.md
 */

export { renderMermaidInWorker, setMermaidWorkerFallback, disposeMermaidWorker } from './client';
export type { MermaidFallbackFn } from './client';
export { isMermaidRenderRequest, isMermaidThemeRequest, isMermaidHealthRequest } from './protocol';
export type {
  MermaidRenderRequest,
  MermaidThemeRequest,
  MermaidHealthRequest,
  MermaidWorkerRequest,
  MermaidWorkerResponse,
} from './protocol';
