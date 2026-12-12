use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use crate::core::index::{SearchHit, SearchIndex};
use crate::error::{AppError, AppResult};

/// Global search index instance.
static SEARCH_INDEX: std::sync::LazyLock<Mutex<Option<SearchIndex>>> =
    std::sync::LazyLock::new(|| Mutex::new(None));

pub fn search_index_lock() -> &'static Mutex<Option<SearchIndex>> {
    &SEARCH_INDEX
}

pub fn search_internal(query: &str, limit: usize) -> AppResult<Vec<SearchHit>> {
    let global = SEARCH_INDEX.lock().unwrap();
    match global.as_ref() {
        Some(index) => index.search(query, limit),
        None => Ok(Vec::new()),
    }
}

/// Build or rebuild the full-text search index for all .md files under the given root.
/// Emits `index-progress` events with `{ done, total }` payload.
/// The index database is stored in the app's data directory, not in the scanned root.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during walkdir + file reads + SQLite FTS inserts for large document trees.
#[tauri::command]
pub async fn build_index(app: AppHandle, root: String) -> AppResult<()> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || build_index_sync(&app_clone, &root))
        .await
        .map_err(|e| AppError::Internal(format!("build_index spawn_blocking failed: {}", e)))?
}

fn build_index_sync(app: &AppHandle, root: &str) -> AppResult<()> {
    tracing::info!(target: "search", "Search index build started: {}", root);
    let root_path = PathBuf::from(root);

    // Store the index in Tauri's app data directory, not in the scanned folder
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::io(format!("cannot resolve app data dir: {}", e)))?;

    // Ensure the app data directory exists
    if !app_data_dir.exists() {
        std::fs::create_dir_all(&app_data_dir)
            .map_err(|e| AppError::io(format!("cannot create app data dir: {}", e)))?;
    }

    let db_path = app_data_dir.join("search-index.db");
    let index = SearchIndex::new(&db_path)?;

    let app_clone = app.clone();
    index.rebuild(&root_path, |done, total| {
        let _ = app_clone.emit(
            "index-progress",
            serde_json::json!({ "done": done, "total": total }),
        );
    })?;

    let mut global = SEARCH_INDEX.lock().unwrap();
    *global = Some(index);

    tracing::info!(target: "search", "Search index build finished: {}", root);
    Ok(())
}

/// Search the index for documents containing the query string.
#[tauri::command]
pub fn search(query: &str, limit: usize) -> AppResult<Vec<SearchHit>> {
    tracing::debug!(target: "search", "Running search: \"{}\" (limit={})", query, limit);
    let global = SEARCH_INDEX.lock().unwrap();
    let results = match global.as_ref() {
        Some(index) => index.search(query, limit),
        None => {
            tracing::warn!(target: "search", "Search index not ready");
            Ok(Vec::new())
        }
    };
    if let Ok(ref hits) = results {
        tracing::info!(target: "search", "Search completed: \"{}\" ({} results)", query, hits.len());
    }
    results
}

/// Incrementally update a single document in the search index.
/// Called on save to avoid full index rebuild.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during paragraph-level hash comparison + FTS INSERT/DELETE operations.
#[tauri::command]
pub async fn upsert_index(path: String, content: String) -> AppResult<()> {
    tracing::debug!(target: "search", "Updating index: {} ({} bytes)", path, content.len());
    tauri::async_runtime::spawn_blocking(move || {
        let global = SEARCH_INDEX.lock().unwrap();
        match global.as_ref() {
            Some(index) => {
                index.upsert_doc(&path, &content)?;
                Ok(())
            }
            None => {
                tracing::debug!(
                    target: "search",
                    "Index update skipped (index not initialized): {} ({} bytes)",
                    path,
                    content.len()
                );
                Ok(())
            }
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("upsert_index spawn_blocking failed: {}", e)))?
}

/// Remove a single document from the search index.
/// Called when a file is deleted, to keep the index in sync.
#[tauri::command]
pub fn remove_doc(path: &str) -> AppResult<()> {
    tracing::debug!(target: "search", "Removing document from index: {}", path);
    let global = SEARCH_INDEX.lock().unwrap();
    match global.as_ref() {
        Some(index) => {
            index.remove_doc(path)?;
            Ok(())
        }
        None => {
            tracing::warn!(target: "search", "Index removal skipped (index not initialized): {}", path);
            Ok(())
        }
    }
}

/// Clean up search index entries for files that no longer exist on disk.
/// Returns the number of removed entries.
#[tauri::command]
pub fn cleanup_index(_app: AppHandle, root: String) -> AppResult<usize> {
    let root_path = PathBuf::from(&root);
    tracing::info!(target: "search", "Cleaning up orphaned index entries: {}", root);
    let global = SEARCH_INDEX.lock().unwrap();
    match global.as_ref() {
        Some(index) => index.cleanup_orphans(&root_path),
        None => {
            tracing::warn!(target: "search", "Index cleanup skipped (index not initialized)");
            Ok(0)
        }
    }
}
