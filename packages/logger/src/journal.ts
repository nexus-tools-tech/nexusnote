/**
 * UserJournal — product-grade user interaction & diagnostic event log.
 *
 * Every event is written at INFO/WARN/ERROR so it appears in daily log files
 * and diagnostics export, even when the console filter is TRACE/DEBUG.
 *
 * Design:
 *   - sessionId correlates all events in one app run
 *   - corrId correlates multi-step actions (e.g. selection drag)
 *   - High-frequency signals are throttled or aggregated
 *   - Never logs document bodies — positions, lengths, counts only
 */

import { flushQueueImmediate, getLogger } from './core';
import { getJournalSessionId, _resetSessionIdForTests } from './session';

export { getJournalSessionId } from './session';

let _journalLog: ReturnType<typeof getLogger> | null = null;

function journalLog() {
  if (!_journalLog) _journalLog = getLogger('UserJournal');
  return _journalLog;
}

const _throttleLast = new Map<string, number>();
const _counters = new Map<string, number>();
const _errorBurst = new Map<string, { last: number; suppressed: number }>();

const RUNTIME_ERROR_THROTTLE_MS = 2500;

export type JournalSeverity = 'info' | 'warn' | 'error';

export interface JournalEventData {
  /** Dot-separated event name, e.g. `selection.end`, `tab.switch`. */
  event: string;
  /** Monotonic sequence within session. */
  seq?: number;
  sessionId?: string;
  /** Correlation id for multi-step actions. */
  corrId?: string;
  path?: string;
  docLength?: number;
  mode?: string;
  [key: string]: unknown;
}

let _eventSeq = 0;
export async function syncJournalSessionToBackend(): Promise<void> {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  if (!win.__TAURI_INTERNALS__ && !win.__TAURI__) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_log_session_id', { sessionId: getJournalSessionId() });
  } catch {
    // non-fatal
  }
}

/** Reset session id (tests only). */
export function _resetJournalSessionForTests(): void {
  _resetSessionIdForTests();
  _eventSeq = 0;
  _throttleLast.clear();
  _counters.clear();
  _errorBurst.clear();
}

function emit(severity: JournalSeverity, data: JournalEventData): void {
  const payload: JournalEventData = {
    sessionId: getJournalSessionId(),
    seq: ++_eventSeq,
    ...data,
  };
  const { event, ...rest } = payload;
  const message = `user.${event}`;
  switch (severity) {
    case 'error':
      journalLog().error(message, rest);
      break;
    case 'warn':
      journalLog().warn(message, rest);
      break;
    default:
      journalLog().info(message, rest);
  }
}

export function journalInfo(event: string, data?: Omit<JournalEventData, 'event'>): void {
  emit('info', { event, ...data });
}

export function journalWarn(event: string, data?: Omit<JournalEventData, 'event'>): void {
  emit('warn', { event, ...data });
}

export function journalError(event: string, data?: Omit<JournalEventData, 'event'>): void {
  emit('error', { event, ...data });
}

/** Throttle identical runtime errors — logs once per window with suppressed count. */
function journalRuntimeError(event: string, data: Omit<JournalEventData, 'event'>): void {
  const key = `${event}:${String(data.message ?? '')}`;
  const now = Date.now();
  const prev = _errorBurst.get(key);
  if (prev && now - prev.last < RUNTIME_ERROR_THROTTLE_MS) {
    prev.suppressed += 1;
    return;
  }
  const duplicateCount = prev ? prev.suppressed + 1 : 1;
  emit('error', {
    event,
    ...data,
    ...(duplicateCount > 1 ? { duplicateCount } : {}),
  });
  _errorBurst.set(key, { last: now, suppressed: 0 });
}

/**
 * Log at most once per `intervalMs` for a given key.
 * Returns true if the event was logged.
 */
export function journalEvery(
  key: string,
  intervalMs: number,
  event: string,
  data?: Omit<JournalEventData, 'event'>,
  severity: JournalSeverity = 'info',
): boolean {
  const now = Date.now();
  const last = _throttleLast.get(key) ?? 0;
  if (now - last < intervalMs) return false;
  _throttleLast.set(key, now);
  emit(severity, { event, ...data });
  return true;
}

/** Increment a counter; optionally flush an aggregate journal line. */
export function journalCount(
  key: string,
  flushEveryMs: number,
  event: string,
  extra?: Omit<JournalEventData, 'event'>,
): void {
  const count = (_counters.get(key) ?? 0) + 1;
  _counters.set(key, count);
  const now = Date.now();
  const last = _throttleLast.get(`count:${key}`) ?? 0;
  if (now - last < flushEveryMs) return;
  _throttleLast.set(`count:${key}`, now);
  emit('info', { event, count, ...extra });
  _counters.set(key, 0);
}

export interface JournalActionScope {
  corrId: string;
  prefix: string;
  startedAt: number;
  ended: boolean;
  end(suffix: string, data?: Omit<JournalEventData, 'event' | 'corrId'>): void;
  warn(suffix: string, data?: Omit<JournalEventData, 'event' | 'corrId'>): void;
}

/** Begin a correlated multi-step user action (selection drag, file open, recover). */
export function beginJournalAction(
  prefix: string,
  data?: Omit<JournalEventData, 'event' | 'corrId'>,
): JournalActionScope {
  const corrId = `${prefix}-${Date.now().toString(36)}`;
  const startedAt = Date.now();
  let ended = false;

  journalInfo(`${prefix}.start`, { corrId, ...data });

  const finish = (
    severity: JournalSeverity,
    suffix: string,
    extra?: Omit<JournalEventData, 'event' | 'corrId'>,
  ) => {
    if (ended) return;
    ended = true;
    emit(severity, {
      event: `${prefix}.${suffix}`,
      corrId,
      durationMs: Date.now() - startedAt,
      ...extra,
    });
  };

  return {
    corrId,
    prefix,
    startedAt,
    get ended() {
      return ended;
    },
    end: (suffix, extra) => finish('info', suffix, extra),
    warn: (suffix, extra) => finish('warn', suffix, extra),
  };
}

export interface FatalCrashInfo {
  type: string;
  message: string;
  source?: string;
  line?: number;
  col?: number;
  stack?: string;
  timestamp: string;
}

export type CrashListener = (crash: FatalCrashInfo) => void;
const _crashListeners: CrashListener[] = [];

export function onFatalCrash(listener: CrashListener): () => void {
  _crashListeners.push(listener);
  return () => {
    const idx = _crashListeners.indexOf(listener);
    if (idx !== -1) _crashListeners.splice(idx, 1);
  };
}

function notifyCrashListeners(info: FatalCrashInfo): void {
  for (const listener of _crashListeners) {
    try {
      listener(info);
    } catch {
      // ignore
    }
  }
}

/** Install global hooks: uncaught errors, unhandled rejections, visibility. */
export function installGlobalJournalHooks(): void {
  if (typeof window === 'undefined') return;
  if ((window as Window & { __nexusJournalHooks?: boolean }).__nexusJournalHooks) return;
  (window as Window & { __nexusJournalHooks?: boolean }).__nexusJournalHooks = true;

  journalInfo('session.start', {
    platform: navigator.platform,
    userAgent: navigator.userAgent.slice(0, 80),
    language: navigator.language,
  });

  window.addEventListener('error', (ev) => {
    const stack = ev.error instanceof Error ? ev.error.stack?.slice(0, 300) : undefined;
    journalRuntimeError('runtime.error', {
      message: ev.message,
      source: ev.filename,
      line: ev.lineno,
      col: ev.colno,
      stack,
    });
    notifyCrashListeners({
      type: ev.error?.name || 'Error',
      message: ev.message || 'Unknown runtime error',
      source: ev.filename,
      line: ev.lineno,
      col: ev.colno,
      stack: ev.error instanceof Error ? ev.error.stack : undefined,
      timestamp: new Date().toISOString(),
    });
  });

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    const message = reason instanceof Error ? reason.message : String(reason);
    const stack = reason instanceof Error ? reason.stack?.slice(0, 200) : undefined;
    journalRuntimeError('runtime.unhandledRejection', {
      message,
      stack,
    });
    notifyCrashListeners({
      type: reason instanceof Error ? reason.name : 'UnhandledRejection',
      message: message || 'Unhandled Promise rejection',
      stack: reason instanceof Error ? reason.stack : undefined,
      timestamp: new Date().toISOString(),
    });
  });

  let lastVisibility: DocumentVisibilityState | null = null;
  document.addEventListener('visibilitychange', () => {
    const state = document.visibilityState;
    if (state === lastVisibility) return;
    lastVisibility = state;
    journalInfo('window.visibility', { state });
  });

  let sessionEnded = false;
  const endSession = () => {
    if (sessionEnded) return;
    sessionEnded = true;
    journalInfo('session.end', { seq: _eventSeq });
    flushQueueImmediate();
  };
  window.addEventListener('pagehide', endSession);
  window.addEventListener('beforeunload', endSession);

  void syncJournalSessionToBackend();
}
