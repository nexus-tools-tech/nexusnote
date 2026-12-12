/**
 * Logger core — no journal dependency (avoids circular imports at startup).
 */

import type { LogEntry, LogLevelValue } from './types';
import { sanitizeForFile } from './sanitize';
import { redactData } from './redact';
import {
  enqueueLog,
  flushQueue,
  installQueueFlushHooks,
  setQueueInvoke,
  truncateMessage,
} from './queue';
import { getJournalSessionId } from './session';

export enum LogLevel {
  TRACE = 'trace',
  DEBUG = 'debug',
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error',
}

const LEVEL_ORDER: Record<LogLevel, number> = {
  [LogLevel.TRACE]: 0,
  [LogLevel.DEBUG]: 1,
  [LogLevel.INFO]: 2,
  [LogLevel.WARN]: 3,
  [LogLevel.ERROR]: 4,
};

/** Console filter — DEV defaults to TRACE. */
let _minLevel: LogLevel = import.meta.env?.DEV ? LogLevel.TRACE : LogLevel.INFO;
/** File filter — defaults to INFO; journal/WARN/ERROR always persist. */
let _fileMinLevel: LogLevel = LogLevel.INFO;

let _tauriInvoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
let _tauriAvailable = false;
let _initPromise: Promise<void> | null = null;
let _flushHooksInstalled = false;

async function detectTauri(): Promise<void> {
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as Record<string, unknown>;
    const inTauri =
      !!(win.__TAURI_INTERNALS__ || win.__TAURI__) || import.meta.env?.TAURI_ENV === true;
    if (!inTauri) return;
    try {
      const mod = await import('@tauri-apps/api/core');
      _tauriInvoke = mod.invoke;
      _tauriAvailable = true;
      setQueueInvoke(_tauriInvoke);
      if (!_flushHooksInstalled) {
        installQueueFlushHooks();
        _flushHooksInstalled = true;
      }
      await flushQueue();
    } catch {
      _tauriAvailable = false;
      if (!_tauriInvoke) {
        setQueueInvoke(null);
      }
    }
  })();

  return _initPromise;
}

detectTauri();

function timestamp(): string {
  return new Date().toISOString();
}

function formatData(data?: Record<string, unknown>): string {
  if (!data || Object.keys(data).length === 0) return '';
  try {
    return ' ' + JSON.stringify(redactData(data));
  } catch {
    return ' [circular]';
  }
}

function formatConsoleMessage(
  level: LogLevel,
  module: string,
  message: string,
  data?: Record<string, unknown>,
): string {
  return `[${timestamp()}] [${level.toUpperCase()}] [${module}] ${message}${formatData(data)}`;
}

function writeToConsole(level: LogLevel, formatted: string): void {
  switch (level) {
    case LogLevel.ERROR:
      console.error(formatted);
      break;
    case LogLevel.WARN:
      console.warn(formatted);
      break;
    case LogLevel.INFO:
      console.log(formatted);
      break;
    case LogLevel.DEBUG:
    case LogLevel.TRACE:
      console.debug(formatted);
      break;
    default:
      console.log(formatted);
  }
}

function shouldLogToConsole(level: LogLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[_minLevel];
}

function shouldLogToFile(level: LogLevel, module: string, message: string): boolean {
  // UserJournal + all warnings/errors always go to file
  if (module === 'UserJournal' || message.startsWith('user.')) return true;
  if (LEVEL_ORDER[level] >= LEVEL_ORDER[LogLevel.WARN]) return true;
  return LEVEL_ORDER[level] >= LEVEL_ORDER[_fileMinLevel];
}

function enrichWithSessionId(data?: Record<string, unknown>): Record<string, unknown> {
  const sessionId = getJournalSessionId();
  if (!data || Object.keys(data).length === 0) {
    return { sessionId };
  }
  if (data.sessionId !== undefined) {
    return data;
  }
  return { ...data, sessionId };
}

function persistToFile(
  level: LogLevel,
  module: string,
  message: string,
  data?: Record<string, unknown>,
): void {
  const safeData = sanitizeForFile(data);
  enqueueLog({
    level: level as LogLevelValue,
    module,
    message: truncateMessage(message),
    data: safeData ? JSON.stringify(safeData) : null,
    timestamp: timestamp(),
    source: 'frontend',
  });
}

function writeLog(
  level: LogLevel,
  module: string,
  message: string,
  data?: Record<string, unknown>,
): void {
  const toConsole = shouldLogToConsole(level);
  const toFile = shouldLogToFile(level, module, message);

  if (!toConsole && !toFile) return;

  const withSession = enrichWithSessionId(data);

  if (toConsole) {
    writeToConsole(level, formatConsoleMessage(level, module, message, withSession));
  }

  if (toFile && (_tauriAvailable || _queuePending())) {
    persistToFile(level, module, message, withSession);
  }
}

function _queuePending(): boolean {
  // Always allow enqueue before Tauri is ready
  return typeof window !== 'undefined';
}

export class Logger {
  readonly module: string;

  constructor(module: string) {
    this.module = module;
  }

  trace(message: string, data?: Record<string, unknown>): void {
    writeLog(LogLevel.TRACE, this.module, message, data);
  }

  debug(message: string, data?: Record<string, unknown>): void {
    writeLog(LogLevel.DEBUG, this.module, message, data);
  }

  info(message: string, data?: Record<string, unknown>): void {
    writeLog(LogLevel.INFO, this.module, message, data);
  }

  warn(message: string, data?: Record<string, unknown>): void {
    writeLog(LogLevel.WARN, this.module, message, data);
  }

  error(message: string, data?: Record<string, unknown>): void {
    writeLog(LogLevel.ERROR, this.module, message, data);
  }
}

export interface SetLogLevelOptions {
  /** File log level; defaults to min(consoleLevel, info) unless explicitly set. */
  fileLevel?: LogLevel;
}

function defaultFileLevel(consoleLevel: LogLevel): LogLevel {
  return LEVEL_ORDER[consoleLevel] < LEVEL_ORDER[LogLevel.INFO]
    ? consoleLevel
    : LogLevel.INFO;
}

/** Rust tracing floor: INFO unless console is TRACE/DEBUG. */
function backendLogLevel(consoleLevel: LogLevel): LogLevel {
  return LEVEL_ORDER[consoleLevel] < LEVEL_ORDER[LogLevel.INFO]
    ? consoleLevel
    : LogLevel.INFO;
}

export function setLogLevel(level: LogLevel, options?: SetLogLevelOptions): void {
  _minLevel = level;
  _fileMinLevel = options?.fileLevel ?? defaultFileLevel(level);
  if (_tauriAvailable && _tauriInvoke) {
    const backendLevel = backendLogLevel(level);
    void _tauriInvoke('set_log_level', { level: backendLevel }).catch((e: unknown) => {
      if (import.meta.env?.DEV) {
        console.warn('[Logger] Failed to sync log level to backend:', e);
      }
    });
  }
}

export function getFileLogLevel(): LogLevel {
  return _fileMinLevel;
}

export function getLogLevel(): LogLevel {
  return _minLevel;
}

export async function reDetectTauri(): Promise<void> {
  const prevInvoke = _tauriInvoke;
  const prevAvailable = _tauriAvailable;
  _initPromise = null;
  _tauriAvailable = false;
  // Keep the previous invoke until detectTauri() succeeds — avoids a flush gap.
  await detectTauri();
  if (!_tauriAvailable && prevInvoke) {
    _tauriInvoke = prevInvoke;
    _tauriAvailable = prevAvailable;
    setQueueInvoke(prevInvoke);
  }
}

export { flushQueue, flushQueueImmediate } from './queue';

const loggers = new Map<string, Logger>();

export function getLogger(module: string): Logger {
  let logger = loggers.get(module);
  if (!logger) {
    logger = new Logger(module);
    loggers.set(module, logger);
  }
  return logger;
}

/** Test helpers — inspect/seed Tauri invoke state. */
export function _setTauriInvokeForTests(
  invoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null,
  available = true,
): void {
  _tauriInvoke = invoke;
  _tauriAvailable = available;
  if (invoke) {
    setQueueInvoke(invoke);
  }
}

export function _getTauriInvokeForTests(): typeof _tauriInvoke {
  return _tauriInvoke;
}

export function _getTauriAvailableForTests(): boolean {
  return _tauriAvailable;
}
