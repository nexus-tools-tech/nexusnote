/**
 * Sentry-compatible crash and bug detection service for NexusNote.
 *
 * Architecture:
 * - Listens for uncaught runtime errors and unhandled promise rejections.
 * - Detects previous session crashes (Rust panics and native SEH) on startup.
 * - Respects user consent:
 *     - 'never': Silent drop. No network, no popups.
 *     - 'always': Uploads quietly in the background without prompting.
 *     - 'ask' (default): Pops up ONLY when an actual crash occurred and is ready to upload!
 * - Never prompts on normal app launch or user login.
 * - Deeply desensitizes paths, tokens, and data before sending.
 * - Anti-spam rate limiting & burst protection (max 10 reports per session).
 * - Offline queueing and retry upon startup.
 */

import { invoke } from '@nexus-note/ipc';
import {
  getLogger,
  getRecentBreadcrumbs,
  onFatalCrash,
  safePath,
  type FatalCrashInfo,
  type LogEntry,
} from '@nexus-note/logger';
import hostExtension from '@nexus-note/host-extension';
import { getSettings, updateSettings } from '../stores/settings.svelte';

const log = getLogger('CrashReporter');

export interface SentryStackFrame {
  filename: string;
  function: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
}

export interface SentryBreadcrumb {
  timestamp: number;
  category: string;
  message: string;
  level: string;
  data?: Record<string, unknown>;
}

export interface SentryEvent {
  event_id: string;
  timestamp: string;
  platform: 'javascript' | 'rust' | 'native';
  level: 'fatal' | 'error' | 'warning' | 'info';
  logger: string;
  release: string;
  environment: string;
  tags: Record<string, string>;
  exception?: {
    values: Array<{
      type: string;
      value: string;
      stacktrace?: {
        frames: SentryStackFrame[];
      };
    }>;
  };
  breadcrumbs?: SentryBreadcrumb[];
  extra?: Record<string, unknown>;
}

export interface PendingCrashReport {
  id: string;
  source: string;
  message: string;
  location?: string | null;
  timestamp: string;
  version: string;
  os: string;
  arch: string;
  recent_logs: string[];
  stack?: string | null;
}

export interface ActiveCrashPrompt {
  id: string;
  title: string;
  summary: string;
  source: 'frontend_runtime' | 'backend_panic' | 'manual_test';
  timestamp: string;
  stack?: string;
  rawPayload: SentryEvent;
  isBackendPanic?: boolean;
}

// ── Rate Limiting & Anti-Spam ────────────────────────────────────────

const BURST_THROTTLE_MS = 5000;
const MAX_SESSION_REPORTS = 10;
let _sessionReportCount = 0;
const _lastReportTimestamps = new Map<string, number>();

export function _resetThrottleForTests(): void {
  _sessionReportCount = 0;
  _lastReportTimestamps.clear();
}

function shouldThrottle(errorKey: string): boolean {
  if (_sessionReportCount >= MAX_SESSION_REPORTS) {
    log.warn('Max crash reports per session exceeded; suppressing report', {
      count: _sessionReportCount,
    });
    return true;
  }
  const now = Date.now();
  const last = _lastReportTimestamps.get(errorKey) ?? 0;
  if (now - last < BURST_THROTTLE_MS) {
    return true;
  }
  _lastReportTimestamps.set(errorKey, now);
  return false;
}

// ── UI Reactive State ────────────────────────────────────────────────

let currentPrompt = $state<ActiveCrashPrompt | null>(null);
let isModalOpen = $state(false);

export function getActiveCrashPrompt(): ActiveCrashPrompt | null {
  return currentPrompt;
}

export function isCrashModalOpen(): boolean {
  return isModalOpen;
}

export function closeCrashModal(): void {
  isModalOpen = false;
  currentPrompt = null;
}

// ── Helpers ──────────────────────────────────────────────────────────

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parseStackTrace(rawStack?: string): SentryStackFrame[] {
  if (!rawStack) return [];
  const lines = rawStack.split('\n');
  const frames: SentryStackFrame[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('at ') && !trimmed.includes('@')) continue;

    const match =
      trimmed.match(/^at\s+(?:(.*)\s+\((.*):(\d+):(\d+)\)|(.*):(\d+):(\d+))$/) ||
      trimmed.match(/^(.*)@(.*):(\d+):(\d+)$/);

    if (match) {
      const fnName = match[1] || match[5] || '<anonymous>';
      const rawFile = match[2] || match[6] || 'unknown';
      const lineno = parseInt(match[3] || match[7] || '0', 10);
      const colno = parseInt(match[4] || match[8] || '0', 10);

      frames.push({
        function: fnName,
        filename: safePath(rawFile),
        lineno: lineno || undefined,
        colno: colno || undefined,
        in_app: !rawFile.includes('node_modules') && !rawFile.includes('tauri://'),
      });
    } else {
      frames.push({
        function: '<raw>',
        filename: safePath(trimmed),
        in_app: true,
      });
    }
  }

  return frames.reverse();
}

function buildBreadcrumbs(): SentryBreadcrumb[] {
  const entries: LogEntry[] = getRecentBreadcrumbs();
  return entries.map((entry) => {
    let dataObj: Record<string, unknown> | undefined;
    if (entry.data) {
      try {
        dataObj = JSON.parse(entry.data) as Record<string, unknown>;
      } catch {
        dataObj = { raw: entry.data };
      }
    }
    return {
      timestamp: new Date(entry.timestamp).getTime() / 1000,
      category: entry.module || 'user',
      message: entry.message,
      level: entry.level === 'error' ? 'error' : entry.level === 'warn' ? 'warning' : 'info',
      data: dataObj,
    };
  });
}

function buildSentryEvent(
  type: string,
  message: string,
  stack?: string,
  source: 'javascript' | 'rust' | 'native' = 'javascript',
  level: 'fatal' | 'error' | 'warning' | 'info' = 'fatal',
  extra?: Record<string, unknown>,
): SentryEvent {
  const frames = parseStackTrace(stack);

  return {
    event_id: generateUUID(),
    timestamp: new Date().toISOString(),
    platform: source,
    level,
    logger: 'CrashReporter',
    release: 'nexusnote@0.1.7',
    environment: import.meta.env?.MODE || 'production',
    tags: {
      platform: navigator.platform,
      language: navigator.language,
      source,
    },
    exception: {
      values: [
        {
          type,
          value: message,
          ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
        },
      ],
    },
    breadcrumbs: buildBreadcrumbs(),
    extra: {
      userAgent: navigator.userAgent,
      url: window.location.href,
      ...extra,
    },
  };
}

// ── Upload Dispatcher ────────────────────────────────────────────────

function isTelemetryEnabledForCurrentHost(): boolean {
  const customDsn = getSettings().sentryDsn?.trim();
  return Boolean(hostExtension.hasTelemetry || customDsn);
}

export async function uploadSentryEvent(event: SentryEvent): Promise<string> {
  const settings = getSettings();
  const dsnOverride = settings.sentryDsn ? settings.sentryDsn.trim() : null;

  if (!hostExtension.hasTelemetry && !dsnOverride) {
    return `oss-disabled-${event.event_id}`;
  }

  log.info('Dispatching crash report to native Sentry reporter', {
    eventId: event.event_id,
    type: event.exception?.values[0]?.type,
  });

  const eventId = hostExtension.sendCrashReport
    ? ((await hostExtension.sendCrashReport(event, dsnOverride || undefined)) ?? event.event_id)
    : await invoke<string>('send_crash_report', {
        payload: event,
        dsn: dsnOverride || undefined,
      });

  _sessionReportCount++;
  log.info('Crash report processed by Sentry', { eventId });
  return eventId;
}

// ── Public Capture APIs ──────────────────────────────────────────────

/**
 * Capture an error manually from any application module.
 */
export async function captureException(
  error: unknown,
  context?: Record<string, unknown>,
): Promise<string | null> {
  if (!isTelemetryEnabledForCurrentHost()) return null;
  const policy = getSettings().crashReporting;
  if (policy === 'never') return null;

  const err = error instanceof Error ? error : new Error(String(error));
  const errorKey = `${err.name}:${err.message}`;
  if (shouldThrottle(errorKey)) return null;

  const event = buildSentryEvent(
    err.name || 'Error',
    err.message || 'Unknown Exception',
    err.stack,
    'javascript',
    'error',
    context,
  );

  if (policy === 'always') {
    try {
      return await uploadSentryEvent(event);
    } catch (e) {
      log.warn('Failed to upload captured exception', { e });
      return null;
    }
  }

  if (isModalOpen) return null;

  currentPrompt = {
    id: event.event_id,
    title: err.name || 'Exception',
    summary: err.message,
    source: 'frontend_runtime',
    timestamp: event.timestamp,
    stack: err.stack,
    rawPayload: event,
    isBackendPanic: false,
  };
  isModalOpen = true;
  return event.event_id;
}

/**
 * Capture a diagnostic message.
 */
export async function captureMessage(
  message: string,
  level: 'info' | 'warning' | 'error' = 'info',
  context?: Record<string, unknown>,
): Promise<string | null> {
  const policy = getSettings().crashReporting;
  if (policy === 'never') return null;

  const event = buildSentryEvent('Message', message, undefined, 'javascript', level, context);

  if (policy === 'always') {
    try {
      return await uploadSentryEvent(event);
    } catch (err) {
      log.debug('captureMessage transport failed (non-fatal)', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }
  return null;
}

// ── User Decision Handlers ───────────────────────────────────────────

export async function confirmSendCrashReport(rememberChoice: boolean): Promise<void> {
  if (!currentPrompt) return;
  const prompt = currentPrompt;

  if (rememberChoice) {
    updateSettings({ crashReporting: 'always' });
    log.info('User remembered crash reporting preference: always');
  }

  try {
    await uploadSentryEvent(prompt.rawPayload);
    if (prompt.isBackendPanic) {
      await invoke('dismiss_pending_crash_report');
    }
  } catch (err) {
    log.warn('Failed to upload confirmed crash report', { err });
  } finally {
    closeCrashModal();
  }
}

export async function dismissCrashReport(rememberChoice: boolean): Promise<void> {
  if (!currentPrompt) return;
  const prompt = currentPrompt;

  if (rememberChoice) {
    updateSettings({ crashReporting: 'never' });
    log.info('User remembered crash reporting preference: never');
  }

  if (prompt.isBackendPanic) {
    try {
      await invoke('dismiss_pending_crash_report');
    } catch {
      // non-fatal
    }
  }

  closeCrashModal();
}

// ── Fatal Crash Listener ─────────────────────────────────────────────

function handleFrontendCrash(info: FatalCrashInfo): void {
  if (!isTelemetryEnabledForCurrentHost()) return;
  const policy = getSettings().crashReporting;
  if (policy === 'never') {
    log.debug('Frontend crash ignored due to user policy (never)');
    return;
  }

  const errorKey = `${info.type}:${info.message}`;
  if (shouldThrottle(errorKey)) {
    log.debug('Duplicate runtime error throttled', { errorKey });
    return;
  }

  const event = buildSentryEvent(
    info.type,
    info.message,
    info.stack,
    'javascript',
    'fatal',
    {
      sourceFile: info.source ? safePath(info.source) : undefined,
      line: info.line,
      col: info.col,
    },
  );

  if (policy === 'always') {
    void uploadSentryEvent(event);
    return;
  }

  // policy === 'ask': Only pop up when an actual crash requires uploading!
  if (isModalOpen) return;

  currentPrompt = {
    id: event.event_id,
    title: info.type || 'Runtime Error',
    summary: info.message || 'An unexpected error occurred in the editor interface.',
    source: 'frontend_runtime',
    timestamp: info.timestamp,
    stack: info.stack,
    rawPayload: event,
    isBackendPanic: false,
  };
  isModalOpen = true;
}

// ── Startup Check for Backend Panics & Native Crashes ────────────────

/**
 * Checks if the previous app session crashed (Rust panic or native crash).
 * Called once during app bootstrap.
 * NOTE: If no crash occurred, this does NOTHING and shows ZERO popups.
 */
export async function checkPendingCrashOnStartup(): Promise<void> {
  if (!isTelemetryEnabledForCurrentHost()) return;
  try {
    const policy = getSettings().crashReporting;

    // Retry any offline queued crash reports in background
    if (policy === 'always') {
      void invoke('retry_pending_crash_reports', {
        dsn: getSettings().sentryDsn || undefined,
      }).catch((err) => {
        log.debug('Failed to retry pending crash reports on startup', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }

    const pending = await invoke<PendingCrashReport | null>('get_pending_crash_report');
    if (!pending) return;

    log.warn('Detected pending crash report from previous session', {
      source: pending.source,
      message: pending.message,
    });

    if (policy === 'never') {
      await invoke('dismiss_pending_crash_report');
      return;
    }

    const event = buildSentryEvent(
      pending.source === 'native_os_crash' ? 'NativeHardCrash' : 'RustPanic',
      pending.message,
      pending.stack || undefined,
      pending.source === 'native_os_crash' ? 'native' : 'rust',
      'fatal',
      {
        location: pending.location,
        version: pending.version,
        os: pending.os,
        arch: pending.arch,
        recentLogsExcerpt: pending.recent_logs,
      },
    );

    if (policy === 'always') {
      try {
        await uploadSentryEvent(event);
        await invoke('dismiss_pending_crash_report');
        log.info('Silently sent previous panic report to Sentry');
      } catch (e) {
        log.warn('Failed to silently upload panic report', { e });
      }
      return;
    }

    // policy === 'ask': Popup ONLY because an actual crash from last time was detected!
    if (isModalOpen) return;

    currentPrompt = {
      id: event.event_id,
      title:
        pending.source === 'native_os_crash'
          ? 'Native Crash (C/C++)'
          : 'Backend Panic (Rust)',
      summary: pending.message,
      source: 'backend_panic',
      timestamp: pending.timestamp,
      stack: pending.stack || pending.location || undefined,
      rawPayload: event,
      isBackendPanic: true,
    };
    isModalOpen = true;
  } catch (err) {
    log.debug('Pending crash check completed with no actions', { err });
  }
}

// ── Manual Diagnostic Test ───────────────────────────────────────────

/**
 * Triggered manually from Preferences -> Advanced -> Test Crash Report.
 */
export function triggerTestCrashReport(): void {
  const testError = new Error('NexusNote Sentry Diagnostic Test Error');
  const event = buildSentryEvent(
    'ManualDiagnosticTest',
    'NexusNote Sentry Diagnostic Test (Triggered by user in Preferences)',
    testError.stack,
    'javascript',
    'error',
    { isManualTest: true },
  );

  const policy = getSettings().crashReporting;
  if (policy === 'always') {
    void uploadSentryEvent(event);
    return;
  }

  currentPrompt = {
    id: event.event_id,
    title: 'Manual Diagnostic Test',
    summary: 'Testing Sentry crash reporting integration and privacy desensitization.',
    source: 'manual_test',
    timestamp: new Date().toISOString(),
    stack: testError.stack,
    rawPayload: event,
    isBackendPanic: false,
  };
  isModalOpen = true;
}

// ── Initialization Hook ──────────────────────────────────────────────

let _initialized = false;

export function initCrashReporter(): void {
  if (_initialized) return;
  _initialized = true;

  onFatalCrash((info) => {
    handleFrontendCrash(info);
  });

  log.debug('Crash reporter initialized with onFatalCrash listener');
}
