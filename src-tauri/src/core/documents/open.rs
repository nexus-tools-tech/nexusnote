use std::path::Path;
use std::time::Instant;

use serde::Serialize;

use crate::core::atomic_write;
use crate::error::{AppError, AppResult};

use super::detector::detect_kind;
use super::image;
use super::kinds::{BinarySubtype, DocumentKind, DocumentMeta};
use super::text;

#[derive(Debug, Clone, Serialize)]
pub struct DocumentOpenResult {
    pub kind: DocumentKind,
    pub path: String,
    pub hash: String,
    pub mtime: u64,
    #[serde(rename = "totalSize")]
    pub total_size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<String>,
    #[serde(rename = "isLargeFile")]
    pub is_large_file: bool,
    #[serde(rename = "loadedBytes")]
    pub loaded_bytes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<DocumentMeta>,
}

pub fn open_document(path: &Path) -> AppResult<DocumentOpenResult> {
    let started = Instant::now();
    tracing::info!(target: "documents", "open_document start: path={:?}", path);

    let kind = detect_kind(path)?;
    let metadata = std::fs::metadata(path).map_err(|e| AppError::io(e.to_string()))?;
    let total_size = metadata.len();
    let _mtime = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    match kind {
        DocumentKind::Text { .. } => {
            let opened = text::open_text(path)?;
            let result = DocumentOpenResult {
                kind: kind.clone(),
                path: path.to_string_lossy().into_owned(),
                hash: opened.hash,
                mtime: opened.mtime,
                total_size: opened.total_size,
                content: Some(opened.content.clone()),
                encoding: Some(opened.encoding),
                is_large_file: opened.is_large_file,
                loaded_bytes: opened.loaded_bytes,
                mime: None,
                meta: None,
            };
            tracing::info!(
                target: "documents",
                "open_document done (text): path={:?}, kind={:?}, total_size={}, loaded_bytes={}, is_large={}, content_chars={}, elapsed_ms={}",
                path,
                kind,
                result.total_size,
                result.loaded_bytes,
                result.is_large_file,
                opened.content.len(),
                started.elapsed().as_millis()
            );
            Ok(result)
        }
        DocumentKind::Binary { subtype, mime } => {
            let hash = atomic_write::quick_file_fingerprint(path)?;
            let file_mtime = atomic_write::read_file_mtime(path)?;
            let mime_value = mime.clone();

            let meta = match subtype {
                BinarySubtype::Pdf => DocumentMeta {
                    mime: Some(mime_value.clone()),
                    encoding: None,
                    page_count: None,
                    width: None,
                    height: None,
                    bookmarks: None,
                },
                BinarySubtype::Image => image::load_image_meta(path)?,
            };

            let result = DocumentOpenResult {
                kind: DocumentKind::Binary { subtype, mime },
                path: path.to_string_lossy().into_owned(),
                hash,
                mtime: file_mtime,
                total_size,
                content: None,
                encoding: None,
                is_large_file: false,
                loaded_bytes: 0,
                mime: Some(mime_value),
                meta: Some(meta),
            };
            tracing::info!(
                target: "documents",
                "open_document done (binary): path={:?}, kind={:?}, total_size={}, elapsed_ms={}",
                path,
                result.kind,
                result.total_size,
                started.elapsed().as_millis()
            );
            Ok(result)
        }
    }
}

pub fn extract_document_text(path: &Path) -> AppResult<String> {
    super::index_extractors::extract_for_index(path)
}
