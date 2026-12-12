/**
 * Mermaid Worker Client �?main-thread API for communicating with the Mermaid Worker.
 *
 * Architecture:
 *  1. Worker-first: tries mermaid-worker; if it fails (diagram needs DOM),
 *     falls back to the iframe-based mermaid-host renderer.
 *  2. Hash-based dedup: concurrent requests for the same diagram code
 *     share a single worker call.
 *  3. Timeout + auto-recreation on worker crash.
 *
 * The fallback client is passed by the host (mermaid-host) so we don't
 * create a circular dependency between the two packages.
 */

import type { MermaidRenderRequest, MermaidWorkerResponse, MermaidWorkerRequest } from './protocol';
import { getLogger, journalInfo, errorFields } from '@nexus-note/logger';
import { attachWorkerLogBridge } from '@nexus-note/logger/worker-bridge';

const log = getLogger('MermaidWorkerClient');

// ── Types ──────────────────────────────────────────────────────────

export type MermaidFallbackFn = (code: string, hash: string) => Promise<string>;

interface PendingRequest {
  code: string;
  hash: string;
  resolve: (svg: string | null) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// ── Worker client ──────────────────────────────────────────────────

class MermaidWorkerClient {
  private worker: Worker | null = null;
  private pending = new Map<number, PendingRequest>();
  private hashToPendingId = new Map<string, number>();
  private idCounter = 0;
  private timeout = 30000; // 30s for complex diagrams
  private fallback: MermaidFallbackFn | null = null;

  /** Register a fallback renderer (iframe-based mermaid-host) for diagrams
   *  that need real DOM measurement (Gantt, Pie, Journey, etc.). */
  setFallback(fn: MermaidFallbackFn): void {
    this.fallback = fn;
  }

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      attachWorkerLogBridge(this.worker, 'Worker:Mermaid');
      this.worker.onmessage = this.handleMessage.bind(this);
      this.worker.onerror = this.handleWorkerError.bind(this);
      this.worker.onmessageerror = this.handleWorkerError.bind(this);
      log.info('Mermaid worker created');
    }
    return this.worker;
  }

  private handleWorkerError(err: ErrorEvent | MessageEvent): void {
    const message =
      err instanceof ErrorEvent ? err.message : 'Worker message deserialization error';
    log.error('Mermaid worker error, terminating', {
      error: message,
      pendingCount: this.pending.size,
    });

    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }

    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`Mermaid worker terminated: ${message}`));
    }
    this.pending.clear();
    this.hashToPendingId.clear();
  }

  private handleMessage(event: MessageEvent<MermaidWorkerResponse>): void {
    const data = event.data as MermaidWorkerResponse & { type?: string };
    if (data && (data as { type?: string }).type === '__nexus_log') return;
    const response = data;
    const pending = this.pending.get(response.id);
    if (!pending) return;

    clearTimeout(pending.timer);
    this.pending.delete(response.id);

    // Clean up dedup key
    for (const [key, id] of this.hashToPendingId) {
      if (id === response.id) {
        this.hashToPendingId.delete(key);
        break;
      }
    }

    if (response.ok && response.svg !== undefined) {
      pending.resolve(response.svg);
    } else if (!response.retryable && this.fallback) {
      log.warn('Mermaid worker cannot handle diagram, falling back to iframe', {
        error: response.error,
      });
      journalInfo('worker.mermaid.fallback', {
        reason: response.error?.slice(0, 80),
      });
      void this.fallback(pending.code, pending.hash)
        .then((svg) => pending.resolve(svg))
        .catch((err) =>
          pending.reject(err instanceof Error ? err : new Error(String(err))),
        );
    } else {
      if (!response.ok) {
        log.warn('Mermaid worker render failed', {
          error: response.error,
          retryable: response.retryable,
        });
      }
      pending.resolve(null);
    }
  }

  /**
   * Schedule a diagram render via the worker.
   * Returns the SVG string, or null if the worker failed (caller should
   * fall back to main-thread rendering).
   *
   * Deduplicates concurrent requests for the same diagram hash.
   */
  schedule(code: string, hash: string, theme?: string): Promise<string | null> {
    // Dedup: if same hash is already pending, chain onto it
    const existingId = this.hashToPendingId.get(hash);
    if (existingId !== undefined) {
      const existing = this.pending.get(existingId);
      if (existing) {
        return new Promise((resolve, reject) => {
          const origResolve = existing.resolve;
          const origReject = existing.reject;
          existing.resolve = (svg) => {
            origResolve(svg);
            resolve(svg);
          };
          existing.reject = (err) => {
            origReject(err);
            reject(err);
          };
        });
      }
    }

    const id = ++this.idCounter;
    const req: MermaidRenderRequest = { id, kind: 'mermaid-render', code, hash, theme };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.hashToPendingId.delete(hash);
        log.warn('Mermaid worker timed out, falling back', { hash: hash.slice(0, 8) });
        journalInfo('worker.mermaid.timeout', { hashPrefix: hash.slice(0, 8) });
        resolve(null);
      }, this.timeout);

      this.pending.set(id, { code, hash, resolve, reject, timer });
      this.hashToPendingId.set(hash, id);
      this.getWorker().postMessage(req);
    });
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Worker disposed'));
    }
    this.pending.clear();
    this.hashToPendingId.clear();
  }
}

// ── Singleton ──────────────────────────────────────────────────────

let client: MermaidWorkerClient | null = null;

function getClient(): MermaidWorkerClient {
  if (!client) {
    client = new MermaidWorkerClient();
  }
  return client;
}

/**
 * Render a Mermaid diagram via the worker.
 * Returns the SVG string, or null if the worker failed
 * (caller should use main-thread fallback).
 */
export function renderMermaidInWorker(
  code: string,
  hash: string,
  theme?: string,
): Promise<string | null> {
  try {
    return getClient().schedule(code, hash, theme);
  } catch (e) {
    log.warn('Failed to schedule mermaid render via worker', { ...errorFields(e) });
    return Promise.resolve(null);
  }
}

/**
 * Set the fallback renderer for diagrams that need DOM measurement.
 */
export function setMermaidWorkerFallback(fn: MermaidFallbackFn): void {
  getClient().setFallback(fn);
}

/**
 * Dispose the mermaid worker singleton.
 */
export function disposeMermaidWorker(): void {
  if (client) {
    client.dispose();
    client = null;
  }
}
