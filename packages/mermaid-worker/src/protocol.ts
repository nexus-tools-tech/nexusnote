/**
 * Mermaid Worker message protocol.
 *
 * Operations:
 *  - mermaid render (diagram code → SVG string)
 *  - Theme configuration update
 *  - Worker health check
 */

export interface MermaidRenderRequest {
  id: number;
  kind: 'mermaid-render';
  /** Raw diagram code (without ```mermaid fences). */
  code: string;
  /** Content-based hash for dedup and caching. */
  hash: string;
  /** Mermaid theme: 'default' | 'dark' | 'forest' | 'neutral'. */
  theme?: string;
}

export interface MermaidThemeRequest {
  id: number;
  kind: 'mermaid-theme';
  /** Mermaid theme: 'default' | 'dark' | 'forest' | 'neutral'. */
  theme: string;
}

export interface MermaidHealthRequest {
  id: number;
  kind: 'mermaid-health';
}

export type MermaidWorkerRequest =
  | MermaidRenderRequest
  | MermaidThemeRequest
  | MermaidHealthRequest;

export interface MermaidWorkerResponse {
  id: number;
  ok: boolean;
  /** Rendered SVG string (when ok=true). */
  svg?: string;
  /** Error message (when ok=false). */
  error?: string;
  /** Whether the error is retryable (false = unsupported diagram type in worker). */
  retryable?: boolean;
  /** Worker health status. */
  healthy?: boolean;
}

/** Check if a request is a render request. */
export function isMermaidRenderRequest(r: MermaidWorkerRequest): r is MermaidRenderRequest {
  return r.kind === 'mermaid-render';
}

/** Check if a request is a theme request. */
export function isMermaidThemeRequest(r: MermaidWorkerRequest): r is MermaidThemeRequest {
  return r.kind === 'mermaid-theme';
}

/** Check if a request is a health check. */
export function isMermaidHealthRequest(r: MermaidWorkerRequest): r is MermaidHealthRequest {
  return r.kind === 'mermaid-health';
}
