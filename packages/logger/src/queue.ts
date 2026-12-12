/**
 * Batched log persistence queue — buffers IPC writes until Tauri is ready.
 */

import type { LogEntry } from './types';

const MAX_QUEUE = 2000;
const BATCH_SIZE = 50;
const FLUSH_INTERVAL_MS = 250;
const MAX_MESSAGE_LEN = 2048;

let _queue: LogEntry[] = [];
let _flushTimer: ReturnType<typeof setTimeout> | null = null;
let _invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
let _flushing = false;

const MAX_BREADCRUMBS = 50;
const _breadcrumbs: LogEntry[] = [];

export function getRecentBreadcrumbs(): LogEntry[] {
  return [..._breadcrumbs];
}

export function setQueueInvoke(
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null,
): void {
  _invoke = invoke;
  if (invoke && _queue.length > 0) {
    scheduleFlush(0);
  }
}

export function truncateMessage(message: string): string {
  if (message.length <= MAX_MESSAGE_LEN) return message;
  return `${message.slice(0, MAX_MESSAGE_LEN)}…[+${message.length - MAX_MESSAGE_LEN} chars]`;
}

export function enqueueLog(entry: LogEntry): void {
  const normalized: LogEntry = {
    ...entry,
    message: truncateMessage(entry.message),
  };

  if (_queue.length >= MAX_QUEUE) {
    _queue.shift();
  }
  _queue.push(normalized);

  if (_breadcrumbs.length >= MAX_BREADCRUMBS) {
    _breadcrumbs.shift();
  }
  _breadcrumbs.push(normalized);

  if (_invoke) {
    scheduleFlush();
  }
}

function scheduleFlush(delay = FLUSH_INTERVAL_MS): void {
  if (_flushTimer !== null) return;
  _flushTimer = setTimeout(() => {
    _flushTimer = null;
    void flushQueue();
  }, delay);
}

/** Cancel pending timer and start flush immediately (used on shutdown). */
export function flushQueueImmediate(): void {
  if (_flushTimer !== null) {
    clearTimeout(_flushTimer);
    _flushTimer = null;
  }
  void flushQueue();
}

/** Flush all queued entries (best-effort). */
export async function flushQueue(): Promise<void> {
  if (_flushing || !_invoke || _queue.length === 0) return;
  _flushing = true;
  try {
    while (_queue.length > 0 && _invoke) {
      const batch = _queue.splice(0, BATCH_SIZE);
      try {
        await _invoke('write_logs', { entries: batch });
      } catch {
        // Re-queue at front on failure
        _queue.unshift(...batch);
        break;
      }
    }
  } finally {
    _flushing = false;
  }
}

export function installQueueFlushHooks(): void {
  if (typeof window === 'undefined') return;
  if ((window as Window & { __nexusLogFlushHooks?: boolean }).__nexusLogFlushHooks) return;
  (window as Window & { __nexusLogFlushHooks?: boolean }).__nexusLogFlushHooks = true;

  const flush = () => {
    flushQueueImmediate();
  };

  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

/** Await flush with a short deadline (tests and shutdown helpers). */
export async function flushQueueWithTimeout(ms = 500): Promise<void> {
  flushQueueImmediate();
  const start = Date.now();
  while (_queue.length > 0 && Date.now() - start < ms) {
    await flushQueue();
    if (_queue.length > 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}

/** Test helper */
export function _resetQueueForTests(): void {
  _queue = [];
  if (_flushTimer !== null) {
    clearTimeout(_flushTimer);
    _flushTimer = null;
  }
  _flushing = false;
}

export function _getQueueLengthForTests(): number {
  return _queue.length;
}

/** Test helper — allow re-installing pagehide flush hooks. */
export function _resetFlushHooksForTests(): void {
  if (typeof window !== 'undefined') {
    delete (window as Window & { __nexusLogFlushHooks?: boolean }).__nexusLogFlushHooks;
  }
}

export const MAX_QUEUE_SIZE = MAX_QUEUE;
