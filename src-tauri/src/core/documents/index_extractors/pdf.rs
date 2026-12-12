use std::path::Path;

use crate::error::AppResult;

use super::super::pdf;

pub fn extract(path: &Path) -> AppResult<String> {
    pdf::extract_pdf_text(path).map_err(|e| {
        let label = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("(unknown)");
        tracing::warn!(
            target: "documents",
            "index pdf extract failed: file={label} err={e}"
        );
        e
    })
}
