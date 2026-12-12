use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::{AppError, AppResult};

const DEFAULT_CACHE_MAX_BYTES: u64 = 500 * 1024 * 1024;

pub fn document_cache_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("document-cache")
}

pub fn pdf_page_cache_path(
    cache_root: &Path,
    file_hash: &str,
    page: u32,
    dpi: u32,
) -> PathBuf {
    cache_root
        .join("pdf")
        .join(file_hash)
        .join(format!("page-{page}-{dpi}.webp"))
}

pub fn ensure_parent(path: &Path) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            tracing::warn!(target: "documents", "ensure_parent: create dir failed err={e}");
            AppError::io(e.to_string())
        })?;
    }
    Ok(())
}

pub fn prune_cache_dir(cache_root: &Path, max_bytes: u64) -> AppResult<u32> {
    if !cache_root.exists() {
        return Ok(0);
    }
    let mut entries: Vec<(PathBuf, u64, u64)> = Vec::new();
    collect_files(cache_root, &mut entries)?;
    let total: u64 = entries.iter().map(|(_, s, _)| s).sum();
    if total <= max_bytes {
        return Ok(0);
    }
    entries.sort_by_key(|(_, _, mtime)| *mtime);
    let mut removed = 0u32;
    let mut current = total;
    for (path, size, _) in entries {
        if current <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            current = current.saturating_sub(size);
            removed += 1;
        }
    }
    Ok(removed)
}

fn collect_files(dir: &Path, out: &mut Vec<(PathBuf, u64, u64)>) -> AppResult<()> {
    for entry in fs::read_dir(dir).map_err(|e| {
        tracing::warn!(target: "documents", "collect_files: read_dir failed err={e}");
        AppError::io(e.to_string())
    })? {
        let entry = entry.map_err(|e| {
            tracing::warn!(target: "documents", "collect_files: read entry failed err={e}");
            AppError::io(e.to_string())
        })?;
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, out)?;
        } else if let Ok(meta) = entry.metadata() {
            let mtime = meta
                .modified()
                .unwrap_or(SystemTime::UNIX_EPOCH)
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs();
            out.push((path, meta.len(), mtime));
        }
    }
    Ok(())
}

pub fn default_cache_limit() -> u64 {
    DEFAULT_CACHE_MAX_BYTES
}
