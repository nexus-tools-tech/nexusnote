import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AutosaveManager } from '@nexus-note/nexus-utils';

describe('AutosaveManager', () => {
  let manager: AutosaveManager;
  let onSave: ReturnType<typeof vi.fn>;
  let onStatusChange: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    onSave = vi.fn().mockResolvedValue(undefined);
    onStatusChange = vi.fn();
    manager = new AutosaveManager({
      delay: 1500,
      onSave,
      onStatusChange,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    manager.dispose();
  });

  it('should create an AutosaveManager with the given delay', () => {
    expect(manager).toBeDefined();
    expect(manager.currentState).toBe('idle');
  });

  it('should call onSave after the delay when schedule() is called', async () => {
    manager.schedule('Hello, world!');

    // Before the delay, onSave should not have been called
    expect(onSave).not.toHaveBeenCalled();
    expect(onStatusChange).toHaveBeenCalledWith('idle');

    // Advance time past the delay
    vi.advanceTimersByTime(1500);

    // Allow the async flush to complete
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith('Hello, world!');
    });
  });

  it('should debounce multiple rapid schedule() calls into one save', async () => {
    manager.schedule('version 1');
    vi.advanceTimersByTime(200);

    manager.schedule('version 2');
    vi.advanceTimersByTime(200);

    manager.schedule('version 3');
    vi.advanceTimersByTime(200);

    // Only 600ms total elapsed — the timer resets on each schedule
    expect(onSave).not.toHaveBeenCalled();

    // Advance past the final delay
    vi.advanceTimersByTime(1500);

    // Only the last content should be saved
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith('version 3');
    });
  });

  it('should flush() immediately trigger a pending save', async () => {
    manager.schedule('flush me');

    // Call flush before the timer fires
    const promise = manager.flush();

    // flush is async — wait for it
    await vi.waitFor(async () => {
      await promise;
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith('flush me');
    });
  });

  it('should cancel() prevent a scheduled save', async () => {
    manager.schedule('will be cancelled');
    manager.cancel();

    // Advance time well past the delay
    vi.advanceTimersByTime(5000);

    // onSave should never be called
    expect(onSave).not.toHaveBeenCalled();
    expect(manager.currentState).toBe('idle');
  });

  it('should initial state be idle', () => {
    expect(manager.currentState).toBe('idle');
  });

  it('should not flush if no content is pending', async () => {
    await manager.flush();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('should not flush if already saving', async () => {
    // Make onSave return a promise that doesn't resolve immediately
    let resolveSave!: () => void;
    onSave = vi.fn().mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolveSave = r;
        }),
    );

    const blockingManager = new AutosaveManager({
      delay: 1500,
      onSave,
    });

    blockingManager.schedule('content');
    vi.advanceTimersByTime(1500);

    // The first flush is in progress
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    // Try to flush again while saving
    await blockingManager.flush();
    // Should not call onSave a second time
    expect(onSave).toHaveBeenCalledTimes(1);

    resolveSave!();
    blockingManager.dispose();
  });

  it('should dispose() clean up the timer', () => {
    manager.schedule('cleanup test');
    manager.dispose();

    // After dispose, the timer should be cleared
    vi.advanceTimersByTime(5000);
    expect(onSave).not.toHaveBeenCalled();
    expect(manager.currentState).toBe('idle');
  });
});
