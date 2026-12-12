/**
 * Generic LRU (Least Recently Used) cache with optional TTL.
 * Used as the in-memory layer of the render cache system.
 */

interface CacheEntry<V> {
  value: V;
  expiresAt: number | null;
}

export class LRUCache<K, V> {
  private map = new Map<K, CacheEntry<V>>();
  private maxSize: number;
  private defaultTTL: number | null;

  constructor(maxSize = 500, defaultTTL: number | null = null) {
    this.maxSize = maxSize;
    this.defaultTTL = defaultTTL;
  }

  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;

    // Check TTL expiry
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }

    // Move to end (most recently used)
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttl?: number): void {
    // Evict oldest if at capacity
    if (this.map.size >= this.maxSize && !this.map.has(key)) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
      }
    }

    const effectiveTTL = ttl ?? this.defaultTTL;
    this.map.set(key, {
      value,
      expiresAt: effectiveTTL !== null ? Date.now() + effectiveTTL : null,
    });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  invalidate(predicate: (key: K) => boolean): number {
    let count = 0;
    for (const key of this.map.keys()) {
      if (predicate(key)) {
        this.map.delete(key);
        count++;
      }
    }
    return count;
  }

  /**
   * Prune expired entries. Unlike get() which only evicts on access,
   * this proactively scans all entries and removes those past their TTL.
   * Returns the number of entries removed.
   */
  prune(): number {
    const now = Date.now();
    let count = 0;
    for (const [key, entry] of this.map) {
      if (entry.expiresAt !== null && now > entry.expiresAt) {
        this.map.delete(key);
        count++;
      }
    }
    return count;
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  keys(): IterableIterator<K> {
    return this.map.keys();
  }
}
