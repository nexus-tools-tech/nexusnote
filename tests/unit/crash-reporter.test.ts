import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getActiveCrashPrompt,
  isCrashModalOpen,
  closeCrashModal,
  checkPendingCrashOnStartup,
  triggerTestCrashReport,
  confirmSendCrashReport,
  dismissCrashReport,
  captureException,
  captureMessage,
  _resetThrottleForTests,
} from '../../apps/desktop/src/lib/services/crash-reporter.svelte';
import { getSettings, updateSettings } from '../../apps/desktop/src/lib/stores/settings.svelte';

vi.mock('@nexus-note/ipc', () => ({
  invoke: vi.fn(),
}));

const mockHostExtension = vi.hoisted(() => ({
  edition: 'official' as const,
  hasAccountUi: true,
  hasTelemetry: true,
}));

vi.mock('@nexus-note/host-extension', () => ({
  default: mockHostExtension,
}));

import { invoke } from '@nexus-note/ipc';

describe('CrashReporter Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHostExtension.hasTelemetry = true;
    closeCrashModal();
    _resetThrottleForTests();
    updateSettings({ crashReporting: 'ask', sentryDsn: '' });
  });

  it('skips telemetry completely when host hasTelemetry=false and no custom DSN', async () => {
    mockHostExtension.hasTelemetry = false;
    await checkPendingCrashOnStartup();
    const res = await captureException(new Error('OSS local error'));
    expect(res).toBeNull();
    expect(isCrashModalOpen()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('does NOT open modal on startup if there is no pending crash', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(null);

    await checkPendingCrashOnStartup();

    expect(isCrashModalOpen()).toBe(false);
    expect(getActiveCrashPrompt()).toBeNull();
  });

  it('opens modal on startup ONLY when a pending backend panic is detected', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      id: 'test-panic-id',
      source: 'rust_panic',
      message: 'Explicit panic at file.rs:42',
      location: 'src/lib.rs:42',
      timestamp: new Date().toISOString(),
      version: '0.1.7',
      os: 'windows',
      arch: 'x86_64',
      recent_logs: ['log line 1', 'log line 2'],
      stack: 'Panic at src/lib.rs:42',
    });

    await checkPendingCrashOnStartup();

    expect(isCrashModalOpen()).toBe(true);
    const prompt = getActiveCrashPrompt();
    expect(prompt).not.toBeNull();
    expect(prompt?.isBackendPanic).toBe(true);
    expect(prompt?.title).toBe('Backend Panic (Rust)');
    expect(prompt?.summary).toContain('Explicit panic');
    expect(prompt?.rawPayload.platform).toBe('rust');
  });

  it('handles native Windows SEH hard crashes (C/C++ PDFium) on startup', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      id: 'native-crash-id',
      source: 'native_os_crash',
      message: 'Native Unhandled Exception: Code 0xC0000005 (Access Violation)',
      location: '0x7FFF12345678',
      timestamp: new Date().toISOString(),
      version: '0.1.7',
      os: 'windows',
      arch: 'x86_64',
      recent_logs: ['pdfium rendering page 1'],
      stack: 'SEH Exception Filter at 0x7FFF12345678',
    });

    await checkPendingCrashOnStartup();

    expect(isCrashModalOpen()).toBe(true);
    const prompt = getActiveCrashPrompt();
    expect(prompt?.title).toBe('Native Crash (C/C++)');
    expect(prompt?.rawPayload.platform).toBe('native');
    expect(prompt?.summary).toContain('Access Violation');
  });

  it('silently sends pending crash if policy is always', async () => {
    updateSettings({ crashReporting: 'always' });
    vi.mocked(invoke)
      .mockResolvedValueOnce({
        id: 'test-panic-id',
        source: 'rust_panic',
        message: 'Explicit panic',
        timestamp: new Date().toISOString(),
        version: '0.1.7',
        os: 'windows',
        arch: 'x86_64',
        recent_logs: [],
      })
      .mockResolvedValueOnce('sentry-event-id') // send_crash_report
      .mockResolvedValueOnce(undefined); // dismiss_pending_crash_report

    await checkPendingCrashOnStartup();

    expect(isCrashModalOpen()).toBe(false);
    expect(invoke).toHaveBeenCalledWith('send_crash_report', expect.any(Object));
    expect(invoke).toHaveBeenCalledWith('dismiss_pending_crash_report');
  });

  it('silently ignores pending crash if policy is never', async () => {
    updateSettings({ crashReporting: 'never' });
    vi.mocked(invoke).mockResolvedValueOnce({
      id: 'test-panic-id',
      source: 'rust_panic',
      message: 'Explicit panic',
      timestamp: new Date().toISOString(),
      version: '0.1.7',
      os: 'windows',
      arch: 'x86_64',
      recent_logs: [],
    });

    await checkPendingCrashOnStartup();

    expect(isCrashModalOpen()).toBe(false);
    expect(invoke).toHaveBeenCalledWith('dismiss_pending_crash_report');
  });

  it('opens modal on manual diagnostic test report trigger', () => {
    triggerTestCrashReport();

    expect(isCrashModalOpen()).toBe(true);
    const prompt = getActiveCrashPrompt();
    expect(prompt?.source).toBe('manual_test');
    expect(prompt?.rawPayload.platform).toBe('javascript');
    expect(prompt?.rawPayload.level).toBe('error');
  });

  it('handles user confirmation to send crash report and remembers choice', async () => {
    triggerTestCrashReport();
    expect(isCrashModalOpen()).toBe(true);

    vi.mocked(invoke).mockResolvedValueOnce('mock-event-id');

    await confirmSendCrashReport(true);

    expect(invoke).toHaveBeenCalledWith('send_crash_report', expect.any(Object));
    expect(getSettings().crashReporting).toBe('always');
    expect(isCrashModalOpen()).toBe(false);
  });

  it('handles user dismissal and remembers never choice', async () => {
    triggerTestCrashReport();
    expect(isCrashModalOpen()).toBe(true);

    await dismissCrashReport(true);

    expect(getSettings().crashReporting).toBe('never');
    expect(isCrashModalOpen()).toBe(false);
  });

  it('captureException opens modal when policy is ask', async () => {
    const error = new TypeError('Cannot read properties of undefined (reading "title")');
    const resultId = await captureException(error, { documentId: 'doc-123' });

    expect(resultId).toBeDefined();
    expect(isCrashModalOpen()).toBe(true);
    const prompt = getActiveCrashPrompt();
    expect(prompt?.title).toBe('TypeError');
    expect(prompt?.summary).toContain('Cannot read properties of undefined');
    expect(prompt?.source).toBe('frontend_runtime');
  });

  it('captureException silently uploads when policy is always', async () => {
    updateSettings({ crashReporting: 'always' });
    vi.mocked(invoke).mockResolvedValueOnce('sentry-auto-id');

    const error = new Error('Silent error test');
    const resultId = await captureException(error);

    expect(resultId).toBe('sentry-auto-id');
    expect(isCrashModalOpen()).toBe(false);
    expect(invoke).toHaveBeenCalledWith('send_crash_report', expect.objectContaining({
      payload: expect.objectContaining({
        logger: 'CrashReporter',
      }),
    }));
  });

  it('captureException does nothing when policy is never', async () => {
    updateSettings({ crashReporting: 'never' });

    const error = new Error('Ignored error');
    const resultId = await captureException(error);

    expect(resultId).toBeNull();
    expect(isCrashModalOpen()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('captureMessage silently uploads when policy is always', async () => {
    updateSettings({ crashReporting: 'always' });
    vi.mocked(invoke).mockResolvedValueOnce('msg-event-id');

    const resultId = await captureMessage('Diagnostic state warning', 'warning', { memoryMb: 512 });

    expect(resultId).toBe('msg-event-id');
    expect(isCrashModalOpen()).toBe(false);
  });

  it('throttles duplicate exceptions within burst debounce window', async () => {
    const error = new Error('Frequent rapid failure');
    const id1 = await captureException(error);
    expect(id1).toBeDefined();

    // Close modal to simulate user dismissal or fast background loop
    closeCrashModal();

    // Immediately trigger same error
    const id2 = await captureException(error);
    expect(id2).toBeNull(); // throttled
  });
});
