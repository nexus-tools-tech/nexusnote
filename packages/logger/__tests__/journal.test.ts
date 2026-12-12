import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  _resetJournalSessionForTests,
  beginJournalAction,
  getJournalSessionId,
  journalCount,
  journalEvery,
  journalInfo,
  Logger,
  setLogLevel,
  LogLevel,
  flushQueueWithTimeout,
} from '../src/index';
import { setQueueInvoke, _resetQueueForTests } from '../src/queue';

describe('UserJournal', () => {
  beforeEach(() => {
    _resetJournalSessionForTests();
    _resetQueueForTests();
    setQueueInvoke(null);
    setLogLevel(LogLevel.INFO);
  });

  it('assigns a stable session id', () => {
    const id = getJournalSessionId();
    expect(id).toMatch(/^s-test-/);
    journalInfo('test.ping', { ok: true });
    expect(getJournalSessionId()).toBe(id);
  });

  it('logs correlated action start/end', () => {
    const spy = vi.spyOn(Logger.prototype, 'info');
    const scope = beginJournalAction('selection', { kind: 'drag' });
    expect(scope.corrId).toContain('selection-');
    scope.end('end', { span: 42 });
    expect(scope.ended).toBe(true);
    const messages = spy.mock.calls.map((c) => c[0]);
    expect(messages.some((m) => String(m).includes('user.selection.start'))).toBe(true);
    expect(messages.some((m) => String(m).includes('user.selection.end'))).toBe(true);
    spy.mockRestore();
  });

  it('throttles high-frequency events', () => {
    const spy = vi.spyOn(Logger.prototype, 'info');
    expect(journalEvery('k', 1000, 'viewport.change', { scrollTop: 1 })).toBe(true);
    expect(journalEvery('k', 1000, 'viewport.change', { scrollTop: 2 })).toBe(false);
    const viewportLogs = spy.mock.calls.filter((c) => String(c[0]).includes('viewport.change'));
    expect(viewportLogs.length).toBe(1);
    spy.mockRestore();
  });

  it('aggregates counted events', () => {
    const spy = vi.spyOn(Logger.prototype, 'info');
    journalCount('edit', 0, 'edit.input', { docLength: 100 });
    const editLogs = spy.mock.calls.filter((c) => String(c[0]).includes('edit.input'));
    expect(editLogs.length).toBe(1);
    expect(editLogs[0][1]).toMatchObject({ count: 1 });
    spy.mockRestore();
  });

  it('emits new domain event names', () => {
    const spy = vi.spyOn(Logger.prototype, 'info');
    journalInfo('ai.chat.start', { modelId: 'gpt-test' });
    journalInfo('workspace.open', { workspaceId: 'ws-1' });
    journalInfo('search.query', { queryLength: 5, resultCount: 2 });
    const messages = spy.mock.calls.map((c) => String(c[0]));
    expect(messages.some((m) => m.includes('user.ai.chat.start'))).toBe(true);
    expect(messages.some((m) => m.includes('user.workspace.open'))).toBe(true);
    expect(messages.some((m) => m.includes('user.search.query'))).toBe(true);
    spy.mockRestore();
  });

  it('throttles duplicate runtime errors', async () => {
    delete (window as Window & { __nexusJournalHooks?: boolean }).__nexusJournalHooks;
    const { installGlobalJournalHooks } = await import('../src/journal');
    const spy = vi.spyOn(Logger.prototype, 'error');
    _resetJournalSessionForTests();
    installGlobalJournalHooks();

    const dispatchError = () => {
      window.dispatchEvent(
        Object.assign(new Event('error'), {
          message: 'No tile at position 42',
          filename: 'test.js',
          lineno: 1,
          colno: 1,
        }),
      );
    };
    dispatchError();
    dispatchError();
    dispatchError();

    const runtimeLogs = spy.mock.calls.filter((c) => String(c[0]).includes('runtime.error'));
    expect(runtimeLogs.length).toBe(1);
    spy.mockRestore();
  });

  it('persists UserJournal when console filter is WARN', async () => {
    const written: Array<{ level: string; module: string; message: string }> = [];
    const invoke = vi.fn(async (_cmd: string, args: { entries: Array<{ level: string; module: string; message: string }> }) => {
      written.push(...args.entries);
    });
    setQueueInvoke(invoke);

    setLogLevel(LogLevel.WARN);
    journalInfo('test.consoleWarn', { ok: true });
    await flushQueueWithTimeout(500);

    expect(invoke).toHaveBeenCalled();
    expect(
      written.some(
        (entry) => entry.level === 'info' && entry.module === 'UserJournal' && entry.message.includes('user.test.consoleWarn'),
      ),
    ).toBe(true);
  });
});
