/**
 * Main-thread bridge: forwards worker postMessage logs to @nexus-note/logger.
 */

import { getLogger } from './core';
import { errorFields } from './error-serialize';

export function attachWorkerLogBridge(worker: Worker, defaultModule: string): void {
  worker.addEventListener('message', (ev: MessageEvent) => {
    const data = ev.data as Record<string, unknown> | null;
    if (!data || data.type !== '__nexus_log') return;
    const module = typeof data.module === 'string' ? data.module : defaultModule;
    const message = typeof data.message === 'string' ? data.message : 'worker log';
    const payload =
      data.data && typeof data.data === 'object'
        ? (data.data as Record<string, unknown>)
        : undefined;
    const log = getLogger(module);
    const level = data.level;
    switch (level) {
      case 'error':
        log.error(message, payload);
        break;
      case 'warn':
        log.warn(message, payload);
        break;
      case 'debug':
        log.debug(message, payload);
        break;
      default:
        log.info(message, payload);
    }
  });

  worker.addEventListener('error', (ev) => {
    getLogger(defaultModule).error('Worker crashed', {
      message: ev.message,
      filename: ev.filename,
      line: ev.lineno,
      col: ev.colno,
    });
  });

  worker.addEventListener('messageerror', () => {
    getLogger(defaultModule).error('Worker message deserialization failed');
  });
}

/** Log worker response errors from protocol handlers. */
export function logWorkerResponseError(
  module: string,
  context: string,
  err: unknown,
  extra?: Record<string, unknown>,
): void {
  getLogger(module).warn(context, { ...errorFields(err), ...extra });
}
