import { describe, it, expect, beforeEach } from 'vitest';
import { LRUCache, RenderCache } from '@nexus-note/cache';

describe('LRUCache', () => {
  let cache: LRUCache<string, number>;

  beforeEach(() => {
    cache = new LRUCache<string, number>(3);
  });

  it('should store and retrieve values', () => {
    cache.set('a', 1);
    expect(cache.get('a')).toBe(1);
  });

  it('should return undefined for missing keys', () => {
    expect(cache.get('missing')).toBeUndefined();
  });

  it('should evict oldest entry when at capacity', () => {
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    cache.set('d', 4); // should evict 'a'

    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    expect(cache.get('c')).toBe(3);
    expect(cache.get('d')).toBe(4);
  });

  it('should move accessed items to most-recently-used', () => {
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);

    // Access 'a' — makes 'b' the oldest
    cache.get('a');

    cache.set('d', 4); // should evict 'b'

    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe(3);
    expect(cache.get('d')).toBe(4);
  });

  it('should support invalidation by predicate', () => {
    cache.set('a1', 1);
    cache.set('a2', 2);
    cache.set('b1', 3);

    const count = cache.invalidate((key) => key.startsWith('a'));
    expect(count).toBe(2);
    expect(cache.get('a1')).toBeUndefined();
    expect(cache.get('a2')).toBeUndefined();
    expect(cache.get('b1')).toBe(3);
  });

  it('should clear all entries', () => {
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('should report correct size', () => {
    expect(cache.size).toBe(0);
    cache.set('a', 1);
    expect(cache.size).toBe(1);
    cache.set('b', 2);
    expect(cache.size).toBe(2);
  });
});

describe('RenderCache', () => {
  let rc: RenderCache;

  beforeEach(() => {
    rc = new RenderCache(100);
  });

  it('should store and retrieve by domain+hash', () => {
    rc.set('math', 'abc', '<span>E=mc²</span>');
    expect(rc.get('math', 'abc')).toBe('<span>E=mc²</span>');
  });

  it('should separate domains', () => {
    rc.set('math', 'abc', 'math-content');
    rc.set('code', 'abc', 'code-content');
    expect(rc.get('math', 'abc')).toBe('math-content');
    expect(rc.get('code', 'abc')).toBe('code-content');
  });

  it('should return undefined for missing entries', () => {
    expect(rc.get('math', 'missing')).toBeUndefined();
  });

  it('should invalidate entire domain', () => {
    rc.set('math', 'h1', 'one');
    rc.set('math', 'h2', 'two');
    rc.set('code', 'h3', 'three');

    rc.invalidateDomain('math');

    expect(rc.get('math', 'h1')).toBeUndefined();
    expect(rc.get('math', 'h2')).toBeUndefined();
    expect(rc.get('code', 'h3')).toBe('three');
  });
});
