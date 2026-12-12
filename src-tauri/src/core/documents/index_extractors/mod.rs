//! Search-index text extractors routed by document kind.

use std::path::Path;

use crate::error::AppResult;

use super::detector::detect_kind;
use super::kinds::{BinarySubtype, DocumentKind, TextSubtype};

mod image;
mod markdown;
mod pdf;
mod plain;

/// Extract plain text for FTS indexing (background-safe).
pub fn extract_for_index(path: &Path) -> AppResult<String> {
    let label = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("(unknown)");
    let kind = detect_kind(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "extract_for_index: detect failed file={label} err={e}"
        );
        e
    })?;
    match kind {
        DocumentKind::Text { subtype, .. } => match subtype {
            TextSubtype::Markdown => markdown::extract(path),
            TextSubtype::Plain | TextSubtype::Code => plain::extract(path),
        },
        DocumentKind::Binary { subtype, .. } => match subtype {
            BinarySubtype::Pdf => pdf::extract(path),
            BinarySubtype::Image => image::extract(path),
        },
    }
}
