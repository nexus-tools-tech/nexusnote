import { describe, it, expect } from 'vitest';
import {
  rebaseTabUpdates,
  mergeAppendTab,
  commitTabList,
} from '../../apps/desktop/src/lib/stores/tab-rebase';

describe('rebaseTabUpdates', () => {
  it('never drops live tabs when a stale one-tab snapshot is committed', () => {
    const live = [
      { id: 'tab-1', file: 'a.txt' },
      { id: 'tab-2', file: 'b.md' },
    ];
    const stale = [{ id: 'tab-1', file: 'a.txt', viewer: 1 }];
    expect(rebaseTabUpdates(live, stale)).toEqual([
      { id: 'tab-1', file: 'a.txt', viewer: 1 },
      { id: 'tab-2', file: 'b.md' },
    ]);
  });

  it('appends tabs that only exist in the incoming patch', () => {
    const live = [{ id: 'tab-1', file: 'a.txt' }];
    const updates = [
      { id: 'tab-1', file: 'a.txt' },
      { id: 'tab-2', file: 'b.md' },
    ];
    expect(rebaseTabUpdates(live, updates)).toEqual(updates);
  });

  it('updates matching ids without reordering live tabs', () => {
    const live = [
      { id: 'tab-1', n: 1 },
      { id: 'tab-2', n: 2 },
      { id: 'tab-3', n: 3 },
    ];
    const updates = [{ id: 'tab-2', n: 20 }];
    expect(rebaseTabUpdates(live, updates).map((t) => t.id)).toEqual(['tab-1', 'tab-2', 'tab-3']);
    expect(rebaseTabUpdates(live, updates)[1]).toEqual({ id: 'tab-2', n: 20 });
  });
});

describe('mergeAppendTab', () => {
  it('appends a new tab', () => {
    const live = [{ id: 'tab-1' }];
    expect(mergeAppendTab(live, { id: 'tab-2' })).toEqual([{ id: 'tab-1' }, { id: 'tab-2' }]);
  });

  it('replaces an existing id in place', () => {
    const live = [{ id: 'tab-1', n: 1 }];
    expect(mergeAppendTab(live, { id: 'tab-1', n: 2 })).toEqual([{ id: 'tab-1', n: 2 }]);
  });
});

describe('commitTabList', () => {
  it('rebases a same-revision 1-tab snapshot onto a live 2-tab list', () => {
    const live = [
      { id: 'tab-1', file: 'a.txt' },
      { id: 'tab-2', file: 'b.md' },
    ];
    const stale = [{ id: 'tab-1', file: 'a.txt', viewer: 1 }];
    const { committed, rebased, droppedIds } = commitTabList(live, stale);
    expect(rebased).toBe(true);
    expect(droppedIds).toEqual(['tab-2']);
    expect(committed.map((t) => t.id)).toEqual(['tab-1', 'tab-2']);
    expect(committed[0]).toEqual({ id: 'tab-1', file: 'a.txt', viewer: 1 });
  });

  it('allows drops only when allowDrop is set', () => {
    const live = [{ id: 'tab-1' }, { id: 'tab-2' }];
    const next = [{ id: 'tab-1' }];
    expect(commitTabList(live, next, { allowDrop: true }).committed).toEqual(next);
    expect(commitTabList(live, next, { allowDrop: true }).rebased).toBe(false);
  });
});
