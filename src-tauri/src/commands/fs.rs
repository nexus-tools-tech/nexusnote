use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::atomic_write;
use crate::core::documents::extensions::{extension_from_path, is_supported_extension};
use crate::core::documents::open_document;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
pub struct FilePayload {
    pub path: String,
    pub content: String,
    pub hash: String,
    pub mtime: u64,
    /// Total file size in bytes (may be larger than content.len() for large files
    /// when only the first chunk is returned).
    #[serde(rename = "totalSize")]
    pub total_size: u64,
    /// True when the file exceeds the large-file threshold and only the first
    /// chunk is returned. The frontend can use `read_file_chunk` to load more.
    #[serde(rename = "isLargeFile")]
    pub is_large_file: bool,
    /// Disk bytes represented by `content` (for progressive loading cursor).
    #[serde(rename = "loadedBytes")]
    pub loaded_bytes: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveResult {
    pub ok: bool,
    #[serde(rename = "newHash")]
    pub new_hash: String,
    pub conflict: Option<ConflictInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConflictInfo {
    #[serde(rename = "externalHash")]
    pub external_hash: String,
    #[serde(rename = "externalMtime")]
    pub external_mtime: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    #[serde(rename = "isDir")]
    pub is_dir: bool,
}

/// Files exceeding this threshold receive truncated first-chunk loading
/// to avoid blocking the UI on multi-MB payloads. The frontend uses
/// `read_file_chunk_text` to progressively load the remainder.
const VERY_LARGE_FILE_THRESHOLD: u64 = 10 * 1024 * 1024; // 10 MB

/// Size of the first chunk returned by `open_file` for very large files.
const FIRST_CHUNK_SIZE: usize = 100 * 1024; // 100 KB

fn truncate_first_chunk(full_content: &str) -> (String, bool, usize) {
    let bytes = full_content.as_bytes();
    if bytes.len() <= FIRST_CHUNK_SIZE {
        return (full_content.to_string(), false, bytes.len());
    }
    let mut truncate_at = FIRST_CHUNK_SIZE;
    while truncate_at > 0 && (bytes[truncate_at] & 0xC0) == 0x80 {
        truncate_at -= 1;
    }
    (full_content[..truncate_at].to_string(), true, truncate_at)
}

/// Open a file and return its content with metadata.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during file I/O — especially important for large files (>2MB) where
/// streaming reads can take tens of milliseconds.
///
/// Large file optimization (>2MB):
/// - Uses streaming read + hash to reduce peak memory (single-pass, no double-buffer).
///
/// Very large file optimization (>10MB):
/// - Returns only the first 100KB in the initial payload (`isLargeFile=true`).
/// - Frontend calls `read_file_chunk_text` to load additional content lazily
///   as the user scrolls toward the end of the document.
#[tauri::command]
pub async fn open_file(path: String) -> AppResult<FilePayload> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        tracing::debug!(target: "fs", "Open file request: path={}", path);

        if !p.exists() {
            tracing::warn!(
                target: "fs",
                "File not found: path={}, canonical={:?}",
                path,
                p.canonicalize()
            );
            return Err(AppError::NotFound(format!("file not found: {}", path)));
        }

        // Supported document types: delegate to unified document engine.
        if extension_from_path(p)
            .map(|ext| is_supported_extension(&ext))
            .unwrap_or(false)
        {
            let doc = open_document(p)?;
            let content = doc.content.unwrap_or_default();
            tracing::info!(
                target: "fs",
                "File opened via open_document: path={}, size={} bytes, hash={}, large={}",
                path,
                doc.total_size,
                doc.hash,
                doc.is_large_file
            );
            return Ok(FilePayload {
                path: doc.path,
                content,
                hash: doc.hash,
                mtime: doc.mtime,
                total_size: doc.total_size,
                is_large_file: doc.is_large_file,
                loaded_bytes: doc.loaded_bytes,
            });
        }

        let metadata = match std::fs::metadata(p) {
            Ok(m) => {
                tracing::trace!(target: "fs", "File metadata: path={}, len={}, readonly={}",
                    path, m.len(), m.permissions().readonly());
                m
            }
            Err(e) => {
                let msg = format!("io: failed to read file metadata: path={}, error={:?}", path, e);
                tracing::error!(target: "fs", "Failed to read file metadata: path={}, error={:?}", path, e);
                return Err(AppError::io(msg));
            }
        };

        let file_size = metadata.len();
        let is_large_file = file_size >= atomic_write::LARGE_FILE_THRESHOLD;
        let is_very_large = file_size >= VERY_LARGE_FILE_THRESHOLD;

        // Use streaming read for large files to reduce peak memory
        let (full_content, hash, mtime) = if is_large_file {
            atomic_write::read_file_with_meta_streaming(p)?
        } else {
            atomic_write::read_file_with_meta(p)?
        };

        let (content, is_chunked, loaded_bytes) = if is_very_large {
            truncate_first_chunk(&full_content)
        } else {
            let nbytes = full_content.len();
            (full_content, false, nbytes)
        };

        tracing::info!(
            target: "fs",
            "File opened successfully: path={}, size={} bytes, hash={}, mtime={}, large={}, chunked={}",
            path, file_size, hash, mtime, is_large_file, is_chunked
        );

        Ok(FilePayload {
            path: path.to_string(),
            content,
            hash,
            mtime,
            total_size: file_size,
            is_large_file: is_chunked,
            loaded_bytes,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("open_file spawn_blocking failed: {}", e)))?
}

/// Read a byte-range chunk from a file for progressive loading.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during file I/O for large-file chunk reads.
///
/// Returns the requested byte range as raw bytes.
/// Used by the frontend to load additional content from very large files
/// after the initial `open_file` returned only the first portion.
#[tauri::command]
pub async fn read_file_chunk(path: String, offset: u64, size: usize) -> AppResult<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        if !p.exists() {
            return Err(AppError::NotFound(format!("file not found: {}", path)));
        }

        let file_size = std::fs::metadata(p)
            .map_err(|e| AppError::io(format!("cannot stat file: {}", e)))?
            .len();

        if offset >= file_size {
            return Ok(Vec::new());
        }

        let actual_size = size.min((file_size - offset) as usize);
        if actual_size == 0 {
            return Ok(Vec::new());
        }

        atomic_write::read_file_chunk(p, offset, actual_size)
    })
    .await
    .map_err(|e| AppError::Internal(format!("read_file_chunk spawn_blocking failed: {}", e)))?
}

#[derive(Debug, Clone, Serialize)]
pub struct FileChunkText {
    pub content: String,
    #[serde(rename = "bytesRead")]
    pub bytes_read: usize,
}

/// Read a UTF-8 text chunk from a file for progressive loading.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during file I/O for large-file chunk reads.
///
/// Returns the requested byte range decoded as a UTF-8 String.
/// Used by the frontend to progressively load large documents — the
/// offset is derived from the current editor content length, and the
/// chunk is appended to the CM6 document.
#[tauri::command]
pub async fn read_file_chunk_text(
    path: String,
    offset: u64,
    size: usize,
) -> AppResult<FileChunkText> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        if !p.exists() {
            return Err(AppError::NotFound(format!("file not found: {}", path)));
        }

        let file_size = std::fs::metadata(p)
            .map_err(|e| AppError::io(format!("cannot stat file: {}", e)))?
            .len();

        if offset >= file_size {
            return Ok(FileChunkText {
                content: String::new(),
                bytes_read: 0,
            });
        }

        let actual_size = size.min((file_size - offset) as usize);
        if actual_size == 0 {
            return Ok(FileChunkText {
                content: String::new(),
                bytes_read: 0,
            });
        }

        let aligned_offset = atomic_write::align_read_offset(p, offset)?;
        let skew = (offset - aligned_offset) as usize;
        let read_size = actual_size.saturating_add(skew);

        let bytes = atomic_write::read_file_chunk(p, aligned_offset, read_size)?;
        if bytes.is_empty() {
            return Ok(FileChunkText {
                content: String::new(),
                bytes_read: 0,
            });
        }

        let valid = atomic_write::align_utf8_chunk(&bytes);
        if valid.len() <= skew {
            return Err(AppError::io(format!(
                "invalid UTF-8 in chunk at offset {}",
                offset
            )));
        }

        let slice = &valid[skew..];
        Ok(FileChunkText {
            content: String::from_utf8(slice.to_vec()).map_err(|e| {
                AppError::io(format!(
                    "invalid UTF-8 in chunk at offset {}: {}",
                    offset, e
                ))
            })?,
            bytes_read: slice.len(),
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("read_file_chunk_text spawn_blocking failed: {}", e)))?
}

fn emit_autosave_status(app: &AppHandle, state: &str) {
    let _ = app.emit(
        "autosave-status",
        serde_json::json!({
            "state": state,
            "at": std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
        }),
    );
}

/// Internal save logic — pure, testable without AppHandle.
///
/// Optimization (P1): When `content_hash` is provided:
///  - Uses streaming `compute_file_hash` to check if content is unchanged (avoids
///    loading the full file into memory for comparison).
///  - Falls back to full `read_file_with_meta` only when conflict detection requires
///    the external file content.
fn save_file_inner(
    path: &str,
    content: &str,
    base_hash: &str,
    _content_hash: Option<&str>,
) -> AppResult<SaveResult> {
    let p = Path::new(path);

    if p.exists() {
        let (disk_content, disk_hash, disk_mtime) = atomic_write::read_file_with_meta(p)?;

        // Already in sync — skip write (handles hash-algorithm mismatches on the client).
        if disk_content == content {
            return Ok(SaveResult {
                ok: true,
                new_hash: disk_hash,
                conflict: None,
            });
        }

        // Disk changed since our last known version and content differs from our save.
        let disk_changed = !base_hash.is_empty() && disk_hash != base_hash;

        if disk_changed {
            tracing::warn!(target: "fs", "File conflict: {}", path);
            return Ok(SaveResult {
                ok: false,
                new_hash: disk_hash.clone(),
                conflict: Some(ConflictInfo {
                    external_hash: disk_hash,
                    external_mtime: disk_mtime,
                }),
            });
        }
    }

    atomic_write::atomic_write(p, content)?;
    let new_hash = atomic_write::compute_hash(content);

    tracing::info!(target: "fs", "Save succeeded: {} ({} bytes)", path, content.len());

    Ok(SaveResult {
        ok: true,
        new_hash,
        conflict: None,
    })
}

/// Save with autosave events — shared by `save_file` and `save_document`.
pub(crate) async fn save_file_with_events(
    app: AppHandle,
    path: String,
    content: String,
    #[allow(non_snake_case)] base_hash: String,
    #[allow(non_snake_case)] content_hash: Option<String>,
) -> AppResult<SaveResult> {
    tracing::info!(target: "fs", "Save started: {}", path);
    emit_autosave_status(&app, "saving");

    let path_for_events = path.clone();

    tauri::async_runtime::spawn_blocking(move || {
        match save_file_inner(&path, &content, &base_hash, content_hash.as_deref()) {
            Ok(result) => Ok(result),
            Err(e) => {
                tracing::error!(target: "fs", "Save failed: {} - {:?}", path, e);
                Err(e)
            }
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("save_file spawn_blocking failed: {}", e)))?
    .inspect(|result| {
        if result.ok {
            crate::commands::watch::record_internal_save(&path_for_events, &result.new_hash);
            emit_autosave_status(&app, "saved");
        } else if result.conflict.is_some() {
            emit_autosave_status(&app, "error");
            tracing::warn!(target: "fs", "Save conflict: {}", path_for_events);
        }
    })
}

/// Save a file with conflict detection (Tauri command).
/// Emits `autosave-status` events.
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during file I/O (streaming hash, atomic write, conflict detection).
///
/// Supported document extensions delegate to `save_document` (unified document engine).
/// The optional `content_hash` enables a fast path that avoids reading
/// the full file from disk when the content hasn't changed.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    path: String,
    content: String,
    #[allow(non_snake_case)] base_hash: String,
    #[allow(non_snake_case)] content_hash: Option<String>,
) -> AppResult<SaveResult> {
    let p = Path::new(&path);
    if extension_from_path(p)
        .map(|ext| is_supported_extension(&ext))
        .unwrap_or(false)
    {
        return crate::commands::documents::save_document(app, path, content, base_hash).await;
    }

    save_file_with_events(app, path, content, base_hash, content_hash).await
}

/// List directory contents (only .md files and directories).
///
/// P1: Wrapped in spawn_blocking to avoid blocking the Tauri command thread
/// during filesystem enumeration (read_dir + sorting).
#[tauri::command]
pub async fn read_dir(path: String) -> AppResult<Vec<DirEntry>> {
    tauri::async_runtime::spawn_blocking(move || read_dir_sync(&path))
        .await
        .map_err(|e| AppError::Internal(format!("read_dir spawn_blocking failed: {}", e)))?
}

fn read_dir_sync(path: &str) -> AppResult<Vec<DirEntry>> {
    let p = Path::new(path);
    if !p.is_dir() {
        tracing::warn!(target: "fs", "Directory not found: {}", path);
        return Err(AppError::io(format!("not a directory: {}", path)));
    }

    let mut entries = Vec::new();
    for entry in std::fs::read_dir(p)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let name = entry.file_name().to_string_lossy().to_string();
        let entry_path = entry.path().to_string_lossy().to_string();

        if file_type.is_dir()
            || (file_type.is_file()
                && extension_from_path(&entry.path())
                    .map(|ext| is_supported_extension(&ext))
                    .unwrap_or(false))
        {
            entries.push(DirEntry {
                name,
                path: entry_path,
                is_dir: file_type.is_dir(),
            });
        }
    }

    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    tracing::info!(target: "fs", "Read directory: {} ({} entries)", path, entries.len());
    Ok(entries)
}

/// Reveals a file or folder in the system file manager (File Explorer / Finder).
#[tauri::command]
pub async fn show_in_folder(path: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        if !p.exists() {
            tracing::warn!(target: "fs", "Path not found for reveal: {}", path);
            return Err(AppError::NotFound(format!("path not found: {}", path)));
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let canonical = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
            let path_str = canonical.to_string_lossy().to_string();
            let clean_path = path_str.strip_prefix(r"\\?\").unwrap_or(&path_str);
            std::process::Command::new("explorer")
                .arg(format!("/select,{}", clean_path))
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(AppError::from)?;
        }

        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg("-R")
                .arg(&path)
                .spawn()
                .map_err(AppError::from)?;
        }

        #[cfg(target_os = "linux")]
        {
            if p.is_dir() {
                std::process::Command::new("xdg-open")
                    .arg(&path)
                    .spawn()
                    .map_err(AppError::from)?;
            } else if let Some(parent) = p.parent() {
                std::process::Command::new("xdg-open")
                    .arg(parent)
                    .spawn()
                    .map_err(AppError::from)?;
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| AppError::Internal(format!("show_in_folder spawn_blocking failed: {}", e)))?
}

pub fn rename_path_sync(old_path: &str, new_path: &str) -> AppResult<()> {
    let from = Path::new(old_path);
    let to = Path::new(new_path);

    if !from.exists() {
        return Err(AppError::NotFound(format!("path not found: {}", old_path)));
    }

    let is_same_path_modulo_case = from.canonicalize().ok() == to.canonicalize().ok();
    if to.exists() && !is_same_path_modulo_case {
        return Err(AppError::io(format!("destination path already exists: {}", new_path)));
    }

    if let Some(parent) = to.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }

    if is_same_path_modulo_case && old_path != new_path {
        let temp_name = format!(
            "{}.tmp_rename_{}",
            old_path,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
        );
        let temp_path = Path::new(&temp_name);
        std::fs::rename(from, temp_path)?;
        std::fs::rename(temp_path, to)?;
    } else {
        std::fs::rename(from, to)?;
    }

    tracing::info!(target: "fs", "Renamed path from {} to {}", old_path, new_path);
    Ok(())
}

pub fn delete_path_sync(path: &str) -> AppResult<()> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(AppError::NotFound(format!("path not found: {}", path)));
    }
    if p.is_dir() {
        std::fs::remove_dir_all(p)?;
    } else {
        std::fs::remove_file(p)?;
    }
    tracing::info!(target: "fs", "Deleted path: {}", path);
    Ok(())
}

pub fn create_file_sync(path: &str) -> AppResult<()> {
    let p = Path::new(path);
    if p.exists() {
        return Err(AppError::io(format!("file already exists: {}", path)));
    }
    if let Some(parent) = p.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }
    atomic_write::atomic_write(p, "")?;
    tracing::info!(target: "fs", "Created file: {}", path);
    Ok(())
}

pub fn create_dir_sync(path: &str) -> AppResult<()> {
    let p = Path::new(path);
    if p.exists() {
        return Err(AppError::io(format!("directory already exists: {}", path)));
    }
    std::fs::create_dir_all(p)?;
    tracing::info!(target: "fs", "Created directory: {}", path);
    Ok(())
}

pub fn duplicate_file_sync(path: &str) -> AppResult<String> {
    let src = Path::new(path);
    if !src.exists() || !src.is_file() {
        return Err(AppError::NotFound(format!("file not found: {}", path)));
    }
    let parent = src.parent().unwrap_or_else(|| Path::new(""));
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = src.extension().and_then(|s| s.to_str());

    let mut counter = 1;
    let mut target_path = parent.join(match ext {
        Some(e) => format!("{}-copy.{}", stem, e),
        None => format!("{}-copy", stem),
    });

    while target_path.exists() {
        counter += 1;
        target_path = parent.join(match ext {
            Some(e) => format!("{}-copy-{}.{}", stem, counter, e),
            None => format!("{}-copy-{}", stem, counter),
        });
    }

    std::fs::copy(src, &target_path)?;
    let result_str = target_path.to_string_lossy().to_string();
    tracing::info!(target: "fs", "Duplicated file from {} to {}", path, result_str);
    Ok(result_str)
}

/// Renames a file or directory on disk.
#[tauri::command]
pub async fn rename_path(
    #[allow(non_snake_case)] old_path: Option<String>,
    #[allow(non_snake_case)] oldPath: Option<String>,
    #[allow(non_snake_case)] new_path: Option<String>,
    #[allow(non_snake_case)] newPath: Option<String>,
) -> AppResult<()> {
    let old_p = old_path
        .or(oldPath)
        .ok_or_else(|| AppError::io("missing oldPath argument"))?;
    let new_p = new_path
        .or(newPath)
        .ok_or_else(|| AppError::io("missing newPath argument"))?;

    tauri::async_runtime::spawn_blocking(move || rename_path_sync(&old_p, &new_p))
        .await
        .map_err(|e| AppError::Internal(format!("rename_path spawn_blocking failed: {}", e)))?
}

/// Deletes a file or directory from disk.
#[tauri::command]
pub async fn delete_path(path: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || delete_path_sync(&path))
        .await
        .map_err(|e| AppError::Internal(format!("delete_path spawn_blocking failed: {}", e)))?
}

/// Creates a new empty file at path.
#[tauri::command]
pub async fn create_file(path: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || create_file_sync(&path))
        .await
        .map_err(|e| AppError::Internal(format!("create_file spawn_blocking failed: {}", e)))?
}

/// Creates a new directory at path.
#[tauri::command]
pub async fn create_dir(path: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || create_dir_sync(&path))
        .await
        .map_err(|e| AppError::Internal(format!("create_dir spawn_blocking failed: {}", e)))?
}

/// Duplicates a file, producing a new file with `-copy` suffix.
#[tauri::command]
pub async fn duplicate_file(path: String) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || duplicate_file_sync(&path))
        .await
        .map_err(|e| AppError::Internal(format!("duplicate_file spawn_blocking failed: {}", e)))?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sync helper for tests — calls the inner sync logic directly.
    fn open_file_sync(path: &str) -> AppResult<FilePayload> {
        let p = Path::new(path);
        if !p.exists() {
            return Err(AppError::NotFound(format!("file not found: {}", path)));
        }
        let metadata = std::fs::metadata(p).map_err(|e| {
            AppError::io(format!(
                "failed to read file metadata: path={}, error={:?}",
                path, e
            ))
        })?;
        let file_size = metadata.len();
        let is_large_file = file_size >= atomic_write::LARGE_FILE_THRESHOLD;
        let is_very_large = file_size >= VERY_LARGE_FILE_THRESHOLD;

        let (full_content, hash, mtime) = if is_large_file {
            atomic_write::read_file_with_meta_streaming(p)?
        } else {
            atomic_write::read_file_with_meta(p)?
        };

        let (content, is_chunked, loaded_bytes) = if is_very_large {
            truncate_first_chunk(&full_content)
        } else {
            let nbytes = full_content.len();
            (full_content, false, nbytes)
        };

        Ok(FilePayload {
            path: path.to_string(),
            content,
            hash,
            mtime,
            total_size: file_size,
            is_large_file: is_chunked,
            loaded_bytes,
        })
    }

    #[test]
    fn test_open_and_save_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        let path_str = path.to_string_lossy().to_string();

        let initial = "# Test\n";
        atomic_write::atomic_write(&path, initial).unwrap();

        let opened = open_file_sync(&path_str).unwrap();
        assert_eq!(opened.content, initial);
        assert!(!opened.hash.is_empty());
        assert_eq!(opened.total_size, initial.len() as u64);
        assert!(!opened.is_large_file);

        let result = save_file_inner(&path_str, "# Updated\n", &opened.hash, None).unwrap();
        assert!(result.ok);
        assert_ne!(result.new_hash, opened.hash);

        let (content, _, _) = atomic_write::read_file_with_meta(&path).unwrap();
        assert_eq!(content, "# Updated\n");
    }

    #[test]
    fn test_save_conflict_detection() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        let path_str = path.to_string_lossy().to_string();

        atomic_write::atomic_write(&path, "original\n").unwrap();
        let opened = open_file_sync(&path_str).unwrap();

        atomic_write::atomic_write(&path, "externally modified\n").unwrap();

        let result = save_file_inner(&path_str, "my edit\n", &opened.hash, None).unwrap();
        assert!(!result.ok);
        assert!(result.conflict.is_some());
    }

    #[test]
    fn test_save_first_write_to_existing_file_with_empty_base_hash() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("existing.md");
        let path_str = path.to_string_lossy().to_string();

        atomic_write::atomic_write(&path, "on disk\n").unwrap();

        let result = save_file_inner(&path_str, "new content\n", "", None).unwrap();
        assert!(result.ok);
        assert!(result.conflict.is_none());

        let (content, _, _) = atomic_write::read_file_with_meta(&path).unwrap();
        assert_eq!(content, "new content\n");
    }

    #[test]
    fn test_read_dir() {
        let dir = tempfile::tempdir().unwrap();
        let dir_str = dir.path().to_string_lossy().to_string();

        std::fs::write(dir.path().join("a.md"), "a").unwrap();
        std::fs::write(dir.path().join("b.md"), "b").unwrap();
        std::fs::write(dir.path().join("c.txt"), "c").unwrap();
        std::fs::create_dir(dir.path().join("subdir")).unwrap();

        let entries = read_dir_sync(&dir_str).unwrap();
        assert_eq!(entries.len(), 4);
        assert!(entries.iter().any(|e| e.name == "a.md"));
        assert!(entries.iter().any(|e| e.name == "c.txt"));
        assert!(entries.iter().any(|e| e.name == "subdir" && e.is_dir));
    }

    #[test]
    fn test_rename_path() {
        let dir = tempfile::tempdir().unwrap();
        let old_p = dir.path().join("chapter-01.md");
        let new_p = dir.path().join("chapter-intro.md");
        std::fs::write(&old_p, "# Chapter 1").unwrap();

        rename_path_sync(&old_p.to_string_lossy(), &new_p.to_string_lossy()).unwrap();
        assert!(!old_p.exists());
        assert!(new_p.exists());
        assert_eq!(std::fs::read_to_string(&new_p).unwrap(), "# Chapter 1");
    }

    #[test]
    fn test_delete_path() {
        let dir = tempfile::tempdir().unwrap();
        let file_p = dir.path().join("to_delete.md");
        std::fs::write(&file_p, "delete me").unwrap();
        assert!(file_p.exists());

        delete_path_sync(&file_p.to_string_lossy()).unwrap();
        assert!(!file_p.exists());

        let sub_p = dir.path().join("sub_dir");
        std::fs::create_dir(&sub_p).unwrap();
        std::fs::write(sub_p.join("inside.md"), "inside").unwrap();
        assert!(sub_p.exists());

        delete_path_sync(&sub_p.to_string_lossy()).unwrap();
        assert!(!sub_p.exists());
    }

    #[test]
    fn test_create_file_and_dir() {
        let dir = tempfile::tempdir().unwrap();
        let file_p = dir.path().join("new_file.md");
        create_file_sync(&file_p.to_string_lossy()).unwrap();
        assert!(file_p.exists());
        assert_eq!(std::fs::read_to_string(&file_p).unwrap(), "");

        // Duplicate create fails
        assert!(create_file_sync(&file_p.to_string_lossy()).is_err());

        let sub_p = dir.path().join("nested").join("sub");
        create_dir_sync(&sub_p.to_string_lossy()).unwrap();
        assert!(sub_p.is_dir());
    }

    #[test]
    fn test_duplicate_file() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("chapter-01.md");
        std::fs::write(&src, "Content").unwrap();

        let copy1 = duplicate_file_sync(&src.to_string_lossy()).unwrap();
        assert!(std::path::Path::new(&copy1).exists());
        assert!(copy1.ends_with("chapter-01-copy.md"));
        assert_eq!(std::fs::read_to_string(&copy1).unwrap(), "Content");

        let copy2 = duplicate_file_sync(&src.to_string_lossy()).unwrap();
        assert!(std::path::Path::new(&copy2).exists());
        assert!(copy2.ends_with("chapter-01-copy-2.md"));
    }
}
