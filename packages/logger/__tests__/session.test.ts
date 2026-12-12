import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getLogger,
  getJournalSessionId,
  LogLevel,
  setLogLevel,
  _resetJournalSessionForTests,
} from '../src/index';
import {
  flushQueueWithTimeout,
  setQueueInvoke,
  _resetQueueForTests,
} from '../src/queue';

describe('frontend sessionId', () => {
  beforeEach(() => {
    _resetQueueForTests();
    _resetJournalSessionForTests();
    setLogLevel(LogLevel.INFO);
  });

  it('injects sessionId into file log data for non-journal loggers', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    setQueueInvoke(invoke);

    getLogger('TestModule').info('hello', { count: 1 });
    await flushQueueWithTimeout(300);

    expect(invoke).toHaveBeenCalled();
    const args = invoke.mock.calls[0]?.[1] as { entries: Array<{ data: string | null }> };
    const entry = args.entries[0];
    expect(entry.data).toBeTruthy();
    const parsed = JSON.parse(entry.data!) as Record<string, unknown>;
    expect(parsed.sessionId).toBe(getJournalSessionId());
    expect(parsed.count).toBe(1);
  });
});
