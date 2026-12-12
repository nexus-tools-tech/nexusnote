import { describe, it, expect } from 'vitest';
import { LRUCache, RenderCache, renderCache } from '../src/index';

describe('Cache public API smoke test', () => {
  it('should export LRUCache class', () => {
    const cache = new LRUCache<string, string>(10);
    expect(cache).toBeInstanceOf(LRUCache);
    expect(typeof cache.get).toBe('function');
    expect(typeof cache.set).toBe('function');
    expect(typeof cache.clear).toBe('function');
    expect(typeof cache.invalidate).toBe('function');
    expect(typeof cache.size).toBe('number');
  });

  it('should export RenderCache class', () => {
    const rc = new RenderCache(50);
    expect(rc).toBeInstanceOf(RenderCache);
    expect(typeof rc.get).toBe('function');
    expect(typeof rc.set).toBe('function');
    expect(typeof rc.invalidateDomain).toBe('function');
  });

  it('should export a singleton renderCache instance', () => {
    expect(renderCache).toBeInstanceOf(RenderCache);
  });
});
