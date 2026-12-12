use std::fs::File;
use std::io::Read;
use std::path::Path;

use crate::error::{AppError, AppResult};

use super::extensions::{extension_from_path, kind_from_extension};
use super::kinds::DocumentKind;

const SNIFF_BYTES: usize = 8192;

fn path_label(path: &Path) -> &str {
    path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("(unknown)")
}

/// Detect document kind via magic bytes (infer) with extension fallback.
pub fn detect_kind(path: &Path) -> AppResult<DocumentKind> {
    if !path.exists() {
        tracing::warn!(target: "documents", "detect_kind: file not found: {}", path_label(path));
        return Err(AppError::NotFound(format!("file not found: {}", path.display())));
    }

    let mut header = vec![0u8; SNIFF_BYTES];
    let mut file = File::open(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "detect_kind: open failed file={} err={e}",
            path_label(path)
        );
        AppError::io(e.to_string())
    })?;
    let n = file.read(&mut header).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "detect_kind: read failed file={} err={e}",
            path_label(path)
        );
        AppError::io(e.to_string())
    })?;
    header.truncate(n);

    if let Some(kind) = infer::get(&header) {
        let mime = kind.mime_type();
        if mime == "application/pdf" {
            return Ok(super::kinds::DocumentKind::Binary {
                subtype: super::kinds::BinarySubtype::Pdf,
                mime: mime.into(),
            });
        }
        if mime.starts_with("image/") {
            return Ok(super::kinds::DocumentKind::Binary {
                subtype: super::kinds::BinarySubtype::Image,
                mime: mime.into(),
            });
        }
        if mime.starts_with("text/") || mime == "application/json" || mime == "application/xml" {
            if let Some(ext) = extension_from_path(path) {
                if let Some(kind) = kind_from_extension(&ext) {
                    return Ok(kind);
                }
            }
            return Ok(DocumentKind::Text {
                subtype: super::kinds::TextSubtype::Plain,
                language: None,
            });
        }
    }

    if let Some(ext) = extension_from_path(path) {
        if let Some(kind) = kind_from_extension(&ext) {
            return Ok(kind);
        }
    }

    tracing::warn!(
        target: "documents",
        "detect_kind: unsupported type file={}",
        path_label(path)
    );
    Err(AppError::io(format!(
        "unsupported or unknown document type: {}",
        path.display()
    )))
}
