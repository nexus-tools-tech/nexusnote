import { describe, expect, it } from 'vitest';
import { updatePoolMembership } from '../pool';

describe('updatePoolMembership', () => {
  it('mounts the active tab on first visit', () => {
    expect(updatePoolMembership([], 'a', ['a', 'b'], 5)).toEqual(['a']);
  });

  it('accumulates visits up to the cap and evicts LRU background tabs', () => {
    let visited: string[] = [];
    const open = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      visited = updatePoolMembership(visited, id, open, 5);
    }
    expect(visited).toEqual(['a', 'b', 'c', 'd', 'e']);
    visited = updatePoolMembership(visited, 'f', open, 5);
    expect(visited).toEqual(['b', 'c', 'd', 'e', 'f']);
  });

  it('never evicts the active tab', () => {
    const visited = updatePoolMembership(['a', 'b', 'c'], 'a', ['a', 'b', 'c'], 2);
    expect(visited).toContain('a');
    expect(visited.length).toBeLessThanOrEqual(2);
  });

  it('drops closed tabs', () => {
    expect(updatePoolMembership(['a', 'b', 'c'], 'c', ['b', 'c'], 5)).toEqual(['b', 'c']);
  });

  it('ignores unknown active ids', () => {
    expect(updatePoolMembership(['a'], 'zzz', ['a'], 5)).toEqual(['a']);
  });

  it('promotes a revisited tab so the hot tab survives the next overflow', () => {
    // `a` is the tab the user keeps coming back to. Under FIFO ordering it
    // stays pinned at the head of the queue and is the first tab evicted once
    // the cap overflows, so every later visit to `a` pays a full Crepe
    // rebuild (remark parse + DOM) instead of a CSS flip.
    const open = ['a', 'b', 'c', 'd'];
    let visited = updatePoolMembership([], 'a', open, 3);
    visited = updatePoolMembership(visited, 'b', open, 3);
    visited = updatePoolMembership(visited, 'c', open, 3);
    expect(visited).toEqual(['a', 'b', 'c']);

    // Revisit `a` — it is already pooled, so only the promotion can change
    // anything.
    visited = updatePoolMembership(visited, 'a', open, 3);
    expect(visited).toEqual(['b', 'c', 'a']);

    // Overflow with a new tab: `a` must survive, `b` is the real LRU victim.
    visited = updatePoolMembership(visited, 'd', open, 3);
    expect(visited).toEqual(['c', 'a', 'd']);
  });

  it('is a no-op when the active tab is already the most recent', () => {
    const visited = ['a', 'b', 'c'];
    expect(updatePoolMembership(visited, 'c', ['a', 'b', 'c'], 5)).toEqual(['a', 'b', 'c']);
  });
});
