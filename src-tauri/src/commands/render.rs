use std::sync::Mutex;

use tauri::Manager;

use crate::core::cache::RenderCache;
use crate::core::markdown::{self, RenderOpts};
use crate::error::{AppError, AppResult};

use tracing::debug;

/// Render Markdown content to HTML using comrak with SQLite-backed caching.
/// This is the single source of truth for semantic rendering.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during comrak parsing (CPU-bound) and SQLite cache I/O.
#[tauri::command]
pub async fn render_html(
    app: tauri::AppHandle,
    content: String,
    gfm: bool,
    math: bool,
    sanitize: bool,
) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        render_html_sync(&app, &content, gfm, math, sanitize)
    })
    .await
    .map_err(|e| AppError::Internal(format!("render_html spawn_blocking failed: {}", e)))?
}

/// Synchronous core — called from spawn_blocking.
fn render_html_sync(
    app: &tauri::AppHandle,
    content: &str,
    gfm: bool,
    math: bool,
    sanitize: bool,
) -> AppResult<String> {
    let opts = RenderOpts {
        gfm,
        math,
        sanitize,
    };

    let content_len = content.len();

    // Build composite hash of content + render options
    let config_str = format!("{}{}{}", gfm, math, sanitize);
    let composite_input = format!("{}||{}", content, config_str);
    let hash = xxhash_rust::xxh3::xxh3_64(composite_input.as_bytes());
    let hash_hex = format!("{:016x}", hash);

    debug!(target: "render",
           "Render request: content_len={}, hash={}, gfm={}, math={}, sanitize={}",
           content_len, hash_hex, gfm, math, sanitize);

    // Check persistent cache
    if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
        if let Ok(cache) = cache.lock() {
            if let Ok(Some(cached)) = cache.get("comrak", &hash_hex) {
                let cached_len = cached.len();
                debug!(target: "render",
                       "Cache hit: hash={}, content_len={}, cached_len={}",
                       hash_hex, content_len, cached_len);
                return Ok(cached);
            } else {
                debug!(target: "render",
                       "Cache miss: hash={}, content_len={}",
                       hash_hex, content_len);
            }
        } else {
            tracing::warn!(target: "render", "Failed to acquire cache lock, skipping cache: hash={}", hash_hex);
        }
    } else {
        tracing::trace!(target: "render", "Cache state not initialized, skipping cache");
    }

    debug!(target: "render",
           "Starting comrak render: hash={}, content_len={}",
           hash_hex, content_len);

    // Render
    match markdown::render_html(content, &opts) {
        Ok(html) => {
            let html_len = html.len();
            debug!(target: "render",
                   "Render succeeded: hash={}, input_len={}, output_len={}",
                   hash_hex, content_len, html_len);

            // Store in cache
            if let Some(cache) = app.try_state::<Mutex<RenderCache>>() {
                if let Ok(cache) = cache.lock() {
                    let _ = cache.set("comrak", &hash_hex, &html);
                    debug!(target: "render",
                           "Wrote to cache: hash={}, html_len={}",
                           hash_hex, html_len);
                }
            }

            Ok(html)
        }
        Err(e) => {
            tracing::error!(
                target: "render",
                "Comrak render failed: hash={}, content_len={}, error={:?}",
                hash_hex, content_len, e
            );
            Err(e)
        }
    }
}
