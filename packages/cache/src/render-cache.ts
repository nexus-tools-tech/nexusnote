import { LRUCache } from './lru';
import { getLogger, journalEvery, errorFields } from '@nexus-note/logger';

const log = getLogger('RenderCache');

/**
 * Domain-aware render cache for formula, diagram, code, and block height results.
 *
 * Two-layer architecture:
 *  - L1 (this): In-memory LRU cache — synchronous, instant access
 *  - L2: Rust-side SQLite persistent cache (accessed via IPC, P1-3)
 *
 * Sync API (`get`/`set`) only touches L1 for performance during render.
 * Async API (`getAsync`/`setAsync`) bridges both layers:
 *  - `getAsync`: L1 miss → L2 invoke → populate L1 → return
 *  - `setAsync`: Set L1 + fire-and-forget L2 write
 *
 * Key format: `${domain}:${hash}`
 */

export type CacheDomain = 'math' | 'mermaid' | 'code' | 'blockHeight';

const DEFAULT_RENDER_CACHE_TTL_MS = 30 * 60 * 1000;

export class RenderCache {
  private lru: LRUCache<string, string>;

  constructor(maxEntries = 2000, ttl = DEFAULT_RENDER_CACHE_TTL_MS) {
    this.lru = new LRUCache<string, string>(maxEntries, ttl);
  }

  private key(domain: string, hash: string): string {
    return `${domain}:${hash}`;
  }

  get(domain: CacheDomain | string, hash: string): string | undefined {
    return this.lru.get(this.key(domain, hash));
  }

  async getAsync(domain: CacheDomain | string, hash: string): Promise<string | undefined> {
    const l1 = this.lru.get(this.key(domain, hash));
    if (l1 !== undefined) return l1;

    try {
      const { get_render_cache } = await import('@nexus-note/ipc/cache-ipc');
      const l2 = await get_render_cache(domain, hash);
      if (l2 !== null) {
        this.lru.set(this.key(domain, hash), l2);
        return l2;
      }
    } catch (e) {
      journalEvery(
        'cache.l2.get.failed',
        10000,
        'cache.l2.get.failed',
        { domain, hash, ...errorFields(e) },
        'warn',
      );
    }

    return undefined;
  }

  set(domain: CacheDomain | string, hash: string, html: string): void {
    this.lru.set(this.key(domain, hash), html);
  }

  async setAsync(domain: CacheDomain | string, hash: string, html: string): Promise<void> {
    this.lru.set(this.key(domain, hash), html);

    try {
      const { set_render_cache } = await import('@nexus-note/ipc/cache-ipc');
      await set_render_cache(domain, hash, html);
    } catch (e) {
      log.warn('L2 render cache write failed', { domain, hash, ...errorFields(e) });
    }
  }

  has(domain: CacheDomain | string, hash: string): boolean {
    return this.lru.has(this.key(domain, hash));
  }

  delete(domain: CacheDomain | string, hash: string): void {
    this.lru.delete(this.key(domain, hash));
  }

  /** Invalidate all entries for a domain (e.g. after theme change). */
  invalidateDomain(domain: CacheDomain | string): void {
    this.lru.invalidate((k) => k.startsWith(`${domain}:`));
  }

  clear(): void {
    this.lru.clear();
  }

  prune(): number {
    return this.lru.prune();
  }

  size(): number {
    return this.lru.size;
  }
}

/** Global singleton render cache instance. */
export const renderCache = new RenderCache();
