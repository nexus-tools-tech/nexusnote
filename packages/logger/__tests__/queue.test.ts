import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  enqueueLog,
  flushQueue,
  flushQueueImmediate,
  flushQueueWithTimeout,
  setQueueInvoke,
  installQueueFlushHooks,
  _resetQueueForTests,
  _getQueueLengthForTests,
  _resetFlushHooksForTests,
  MAX_QUEUE_SIZE,
} from '../src/queue';

describe('log queue', () => {
  beforeEach(() => {
    _resetQueueForTests();
    _resetFlushHooksForTests();
    setQueueInvoke(null);
  });

  it('flushQueueImmediate drains when invoke is set', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    setQueueInvoke(invoke);
    enqueueLog({
      level: 'info',
      module: 'Test',
      message: 'hello',
      data: null,
      timestamp: new Date().toISOString(),
      source: 'frontend',
    });
    flushQueueImmediate();
    await flushQueueWithTimeout(200);
    expect(invoke).toHaveBeenCalled();
    expect(_getQueueLengthForTests()).toBe(0);
  });

  it('buffers until invoke is registered', async () => {
    enqueueLog({
      level: 'info',
      module: 'Test',
      message: 'buffered',
      data: null,
      timestamp: new Date().toISOString(),
      source: 'frontend',
    });
    expect(_getQueueLengthForTests()).toBe(1);
    const invoke = vi.fn().mockResolvedValue(undefined);
    setQueueInvoke(invoke);
    await flushQueue();
    expect(_getQueueLengthForTests()).toBe(0);
  });

  it('re-queues batch when invoke fails', async () => {
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('ipc down'))
      .mockResolvedValue(undefined);
    setQueueInvoke(invoke);
    enqueueLog({
      level: 'info',
      module: 'Test',
      message: 'retry-me',
      data: null,
      timestamp: new Date().toISOString(),
      source: 'frontend',
    });
    await flushQueue();
    expect(_getQueueLengthForTests()).toBe(1);
    await flushQueue();
    expect(_getQueueLengthForTests()).toBe(0);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('evicts oldest entry when queue exceeds MAX_QUEUE', () => {
    for (let i = 0; i < MAX_QUEUE_SIZE + 1; i++) {
      enqueueLog({
        level: 'info',
        module: 'Test',
        message: `msg-${i}`,
        data: null,
        timestamp: new Date().toISOString(),
        source: 'frontend',
      });
    }
    expect(_getQueueLengthForTests()).toBe(MAX_QUEUE_SIZE);
  });

  it('installQueueFlushHooks flushes on pagehide', async () => {
    const listeners = new Map<string, EventListener>();
    const addSpy = vi
      .spyOn(window, 'addEventListener')
      .mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') {
          listeners.set(type, listener);
        }
      });

    installQueueFlushHooks();
    const invoke = vi.fn().mockResolvedValue(undefined);
    setQueueInvoke(invoke);
    enqueueLog({
      level: 'info',
      module: 'Test',
      message: 'pagehide',
      data: null,
      timestamp: new Date().toISOString(),
      source: 'frontend',
    });

    const pagehide = listeners.get('pagehide');
    expect(pagehide).toBeTypeOf('function');
    pagehide?.(new Event('pagehide'));
    await flushQueueWithTimeout(200);
    expect(invoke).toHaveBeenCalled();
    expect(_getQueueLengthForTests()).toBe(0);

    addSpy.mockRestore();
  });
});
