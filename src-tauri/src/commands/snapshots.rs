use std::path::Path;
use std::sync::Mutex;

use crate::core::snapshots::{SnapshotDetail, SnapshotStore, SnapshotSummary};
use crate::error::AppResult;

/// Global snapshot store instance.
static SNAPSHOT_STORE: std::sync::LazyLock<Mutex<Option<SnapshotStore>>> =
    std::sync::LazyLock::new(|| Mutex::new(None));

/// Initialize the snapshot store (called from setup).
pub fn init_snapshot_store(app_data_dir: &Path) -> AppResult<()> {
    let db_path = app_data_dir.join("snapshots.db");
    let store = SnapshotStore::new(&db_path)?;
    let mut global = SNAPSHOT_STORE.lock().unwrap();
    *global = Some(store);
    Ok(())
}

/// Save a snapshot of the document content before a save operation.
/// Returns the snapshot ID.
pub fn save_snapshot_internal(
    path: &str,
    content_hash: &str,
    content: &str,
    label: &str,
) -> AppResult<i64> {
    let global = SNAPSHOT_STORE.lock().unwrap();
    match global.as_ref() {
        Some(store) => store.save(path, content_hash, content, label),
        None => Err(crate::error::AppError::Snapshot(
            "Snapshot store not initialized".into(),
        )),
    }
}

#[tauri::command]
pub fn save_snapshot(path: &str, content_hash: &str, content: &str, label: &str) -> AppResult<i64> {
    let id = save_snapshot_internal(path, content_hash, content, label)?;
    tracing::info!(
        target: "snapshots",
        "save_snapshot: path={}, id={}, label={}, size={}",
        path,
        id,
        label,
        content.len()
    );
    // Count-based pruning: keep max 50 snapshots per document
    let global = SNAPSHOT_STORE.lock().unwrap();
    if let Some(store) = global.as_ref() {
        let pruned = store.prune(path, 50)?;
        if pruned > 0 {
            tracing::debug!(target: "snapshots", "Pruned {} old snapshots by count", pruned);
        }
        const MAX_SNAPSHOT_SIZE_PER_PATH: i64 = 10 * 1024 * 1024;
        const MIN_KEEP_SNAPSHOTS: usize = 5;
        let size_pruned =
            store.prune_by_size(path, MAX_SNAPSHOT_SIZE_PER_PATH, MIN_KEEP_SNAPSHOTS)?;
        if size_pruned > 0 {
            tracing::debug!(target: "snapshots", "Pruned {} old snapshots by size (exceeds 10MB limit)", size_pruned);
        }
    }
    Ok(id)
}

/// List snapshots for a given document path.
#[tauri::command]
pub fn list_snapshots(path: &str, limit: usize) -> AppResult<Vec<SnapshotSummary>> {
    tracing::debug!(target: "snapshots", "Listing snapshots: path={}, limit={}", path, limit);
    let global = SNAPSHOT_STORE.lock().unwrap();
    match global.as_ref() {
        Some(store) => store.list(path, limit),
        None => Ok(Vec::new()),
    }
}

/// Get a full snapshot by ID (for restore).
#[tauri::command]
pub fn get_snapshot(id: i64) -> AppResult<Option<SnapshotDetail>> {
    tracing::info!(target: "snapshots", "get_snapshot: id={}", id);
    let global = SNAPSHOT_STORE.lock().unwrap();
    match global.as_ref() {
        Some(store) => store.get(id),
        None => Ok(None),
    }
}

/// Delete a snapshot by ID.
#[tauri::command]
pub fn delete_snapshot(id: i64) -> AppResult<bool> {
    tracing::info!(target: "snapshots", "delete_snapshot: id={}", id);
    let global = SNAPSHOT_STORE.lock().unwrap();
    match global.as_ref() {
        Some(store) => store.delete(id),
        None => Ok(false),
    }
}
