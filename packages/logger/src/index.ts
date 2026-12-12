/**
 * @nexus-note/logger — unified frontend logging
 *
 * Five levels: TRACE / DEBUG / INFO / WARN / ERROR
 * - Module-scoped loggers via getLogger()
 * - Structured data (redacted before file persistence)
 * - Console output always; Tauri IPC persists to unified log file
 * - UserJournal for product-grade user action diagnostics
 */

export type { LogEntry, LogLevelValue, LogSource } from './types';
export { redactData, redactJsonString } from './redact';
export {
  sanitizeForFile,
  MAX_LOG_STRING_LEN,
  MAX_ERROR_STRING_LEN,
  MAX_STACK_LEN,
} from './sanitize';
export { serializeError, errorFields, type SerializedError } from './error-serialize';
export { safePath, safePathFields, setLogPathContext, getLogPathContext } from './path';

export {
  Logger,
  LogLevel,
  getLogger,
  setLogLevel,
  getLogLevel,
  getFileLogLevel,
  reDetectTauri,
  flushQueue,
  flushQueueImmediate,
  type SetLogLevelOptions,
} from './core';

export {
  getJournalSessionId,
  journalInfo,
  journalWarn,
  journalError,
  journalEvery,
  journalCount,
  beginJournalAction,
  installGlobalJournalHooks,
  syncJournalSessionToBackend,
  onFatalCrash,
  _resetJournalSessionForTests,
} from './journal';
export type {
  JournalEventData,
  JournalActionScope,
  JournalSeverity,
  FatalCrashInfo,
  CrashListener,
} from './journal';

export {
  enqueueLog,
  getRecentBreadcrumbs,
  flushQueueWithTimeout,
  setQueueInvoke,
  _resetQueueForTests,
  _getQueueLengthForTests,
  _resetFlushHooksForTests,
  MAX_QUEUE_SIZE,
} from './queue';

import { getLogger } from './core';

export default getLogger('App');
