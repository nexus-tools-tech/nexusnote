/**
 * Render Cache IPC — frontend wrappers for the L2 persistent cache.
 *
 * These call the Rust-backed SQLite render cache via Tauri invoke.
 * The frontend RenderCache (in-memory LRU) uses these as L2 fallback.
 *
 * P1-3: Frontend L1 (memory) → IPC → Rust L2 (SQLite)
 */

import { invoke } from './invoke';

/**
 * Get a cached render result from the persistent L2 cache.
 * Returns null if no entry exists for the given domain+hash.
 */
export function get_render_cache(domain: string, hash: string): Promise<string | null> {
  return invoke('get_render_cache', { domain, hash });
}

/**
 * Store a render result in the persistent L2 cache.
 * Fire-and-forget: errors are logged but not propagated.
 */
export function set_render_cache(domain: string, hash: string, html: string): Promise<void> {
  return invoke('set_render_cache', { domain, hash, html });
}

/**
 * Invalidate cache entries for a domain.
 * If domain is omitted, invalidates all cached entries.
 * Returns the number of entries removed.
 */
export function invalidate_render_cache(domain?: string): Promise<number> {
  return invoke('invalidate_render_cache', { domain: domain ?? null });
}
