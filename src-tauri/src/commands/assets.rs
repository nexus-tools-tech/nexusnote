use std::path::Path;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

/// Import an asset (image, attachment) relative to a document or workspace.
/// Saves the file to an `_assets/` subdirectory next to the document
/// (or workspace / app data) and returns the relative path for Markdown reference.
#[tauri::command]
pub fn import_asset(
    app: AppHandle,
    doc_path: Option<String>,
    bytes: Vec<u8>,
    ext: Option<String>,
) -> AppResult<String> {
    let clean_ext = ext
        .as_deref()
        .map(|s| s.trim().trim_start_matches('.'))
        .filter(|s| !s.is_empty())
        .unwrap_or("png");

    tracing::info!(
        target: "assets",
        "Importing asset: doc={:?}, ext={}, size={}",
        doc_path,
        clean_ext,
        bytes.len()
    );

    let (assets_dir, is_relative) = if let Some(dp) = doc_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let p = Path::new(dp);
        let dir = if p.is_dir() {
            p.to_path_buf()
        } else if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() {
                parent.to_path_buf()
            } else {
                p.to_path_buf()
            }
        } else {
            p.to_path_buf()
        };
        (dir.join("_assets"), true)
    } else {
        let fallback = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::io(format!("failed to get app_data_dir: {}", e)))?
            .join("assets");
        (fallback, false)
    };

    let filename = save_asset_dedup(&assets_dir, &bytes, clean_ext)?;

    if is_relative {
        Ok(format!("_assets/{}", filename))
    } else {
        let full_path = assets_dir.join(&filename);
        Ok(full_path.to_string_lossy().replace('\\', "/"))
    }
}

pub fn save_asset_dedup(assets_dir: &Path, bytes: &[u8], ext: &str) -> AppResult<String> {
    if !assets_dir.exists() {
        std::fs::create_dir_all(assets_dir)?;
    }

    // Generate a unique filename based on content hash (xxhash64)
    let hash = xxhash_rust::xxh64::xxh64(bytes, 0);
    let filename = format!("{:016x}.{}", hash, ext.trim_start_matches('.'));
    let file_path = assets_dir.join(&filename);

    // Only write if file doesn't already exist (dedup by content hash)
    if !file_path.exists() {
        std::fs::write(&file_path, bytes)?;
    }

    Ok(filename)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_save_asset_dedup() {
        let temp_dir = tempfile::tempdir().unwrap();
        let assets_dir = temp_dir.path().join("_assets");
        let sample_bytes = b"fake-image-bytes-12345";

        let filename1 = save_asset_dedup(&assets_dir, sample_bytes, "png").unwrap();
        assert!(filename1.ends_with(".png"));
        let path1 = assets_dir.join(&filename1);
        assert!(path1.exists());
        assert_eq!(std::fs::read(&path1).unwrap(), sample_bytes);

        // Deduplication: saving same bytes returns identical filename and doesn't fail
        let filename2 = save_asset_dedup(&assets_dir, sample_bytes, ".png").unwrap();
        assert_eq!(filename1, filename2);
    }
}
