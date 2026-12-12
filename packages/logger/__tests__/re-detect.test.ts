import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  reDetectTauri,
  _setTauriInvokeForTests,
  _getTauriInvokeForTests,
  _getTauriAvailableForTests,
} from '../src/core';
import { _resetQueueForTests, setQueueInvoke } from '../src/queue';

describe('reDetectTauri', () => {
  beforeEach(() => {
    _resetQueueForTests();
    setQueueInvoke(null);
    _setTauriInvokeForTests(null, false);
  });

  it('restores previous invoke when redetect cannot attach Tauri', async () => {
    const prevInvoke = vi.fn().mockResolvedValue(undefined);
    _setTauriInvokeForTests(prevInvoke, true);

    await reDetectTauri();

    expect(_getTauriInvokeForTests()).toBe(prevInvoke);
    expect(_getTauriAvailableForTests()).toBe(true);
  });
});
