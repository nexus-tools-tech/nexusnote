use std::sync::Mutex;

use tauri::Manager;

use crate::core::cache::RenderCache;
use crate::error::AppResult;

/// Get a cached render result by domain and hash.
/// Returns `null` if no cached entry exists.
#[tauri::command]
pub fn get_render_cache(
    app: tauri::AppHandle,
    domain: String,
    hash: String,
) -> AppResult<Option<String>> {
    tracing::info!(target: "cache", "get_render_cache: domain={domain}");
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            return cache.get(&domain, &hash).map_err(|e| {
                tracing::warn!(target: "cache", "get_render_cache failed: domain={domain} err={e}");
                e
            });
        }
        tracing::warn!(target: "cache", "get_render_cache: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "get_render_cache: cache state not initialized");
    }
    Ok(None)
}

/// Store a render result in the persistent SQLite cache.
#[tauri::command]
pub fn set_render_cache(
    app: tauri::AppHandle,
    domain: String,
    hash: String,
    html: String,
) -> AppResult<()> {
    tracing::info!(
        target: "cache",
        "set_render_cache: domain={domain} html_len={}",
        html.len()
    );
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            return cache.set(&domain, &hash, &html).map_err(|e| {
                tracing::warn!(target: "cache", "set_render_cache failed: domain={domain} err={e}");
                e
            });
        }
        tracing::warn!(target: "cache", "set_render_cache: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "set_render_cache: cache state not initialized");
    }
    Ok(())
}

/// Invalidate cached entries for a domain (or all domains if None).
/// Returns the number of entries removed.
#[tauri::command]
pub fn invalidate_render_cache(app: tauri::AppHandle, domain: Option<String>) -> AppResult<usize> {
    tracing::info!(
        target: "cache",
        "invalidate_render_cache: domain={:?}",
        domain.as_deref()
    );
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            if let Some(d) = domain {
                return cache.invalidate_domain(&d).map_err(|e| {
                    tracing::warn!(
                        target: "cache",
                        "invalidate_render_cache failed: domain={d} err={e}"
                    );
                    e
                });
            }
            return cache.clear_all().map_err(|e| {
                tracing::warn!(target: "cache", "invalidate_render_cache clear_all failed: err={e}");
                e
            });
        }
        tracing::warn!(target: "cache", "invalidate_render_cache: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "invalidate_render_cache: cache state not initialized");
    }
    Ok(0)
}

/// Prune render cache entries older than `days` days.
/// Returns the number of entries removed.
///
/// Exposed as a Tauri command so the frontend can trigger cleanup
/// on-demand (e.g., after theme changes). The backend also runs
/// this at startup (prune 7-day-old entries) and periodically
/// (every 10 minutes, 50MB size cap).
#[tauri::command]
pub fn prune_render_cache(app: tauri::AppHandle, days: i64) -> AppResult<usize> {
    tracing::info!(target: "cache", "prune_render_cache: days={days}");
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            return cache.prune_older_than(days).map_err(|e| {
                tracing::warn!(target: "cache", "prune_render_cache failed: days={days} err={e}");
                e
            });
        }
        tracing::warn!(target: "cache", "prune_render_cache: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "prune_render_cache: cache state not initialized");
    }
    Ok(0)
}

/// Prune render cache to fit within a size budget (bytes).
/// Returns the number of entries removed.
#[tauri::command]
pub fn prune_render_cache_size(app: tauri::AppHandle, max_size_bytes: usize) -> AppResult<usize> {
    tracing::info!(target: "cache", "prune_render_cache_size: max_size_bytes={max_size_bytes}");
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            return cache.prune_to_size(max_size_bytes).map_err(|e| {
                tracing::warn!(
                    target: "cache",
                    "prune_render_cache_size failed: max_size_bytes={max_size_bytes} err={e}"
                );
                e
            });
        }
        tracing::warn!(target: "cache", "prune_render_cache_size: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "prune_render_cache_size: cache state not initialized");
    }
    Ok(0)
}

/// Estimate the total size of the render cache in bytes.
#[tauri::command]
pub fn estimate_cache_size(app: tauri::AppHandle) -> AppResult<usize> {
    tracing::info!(target: "cache", "estimate_cache_size");
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            return cache.estimate_size().map_err(|e| {
                tracing::warn!(target: "cache", "estimate_cache_size failed: err={e}");
                e
            });
        }
        tracing::warn!(target: "cache", "estimate_cache_size: failed to acquire cache lock");
    } else {
        tracing::warn!(target: "cache", "estimate_cache_size: cache state not initialized");
    }
    Ok(0)
}
