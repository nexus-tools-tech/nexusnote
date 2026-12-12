/**
 * Minimal worker-side log helper — posts to main thread via postMessage.
 * Workers cannot call Tauri; the client attaches a bridge with attachWorkerLogBridge().
 */

export type WorkerLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface WorkerLogMessage {
  type: '__nexus_log';
  level: WorkerLogLevel;
  module: string;
  message: string;
  data?: Record<string, unknown>;
}

export function workerLog(
  level: WorkerLogLevel,
  module: string,
  message: string,
  data?: Record<string, unknown>,
): void {
  const payload: WorkerLogMessage = { type: '__nexus_log', level, module, message, data };
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.postMessage(payload);
  }
}

export function installWorkerErrorHooks(module: string): void {
  if (typeof self === 'undefined') return;
  self.addEventListener('error', (ev) => {
    workerLog('error', module, 'worker uncaught error', {
      message: ev.message,
      filename: ev.filename,
      line: ev.lineno,
      col: ev.colno,
    });
  });
  self.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    workerLog('error', module, 'worker unhandled rejection', {
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
}
