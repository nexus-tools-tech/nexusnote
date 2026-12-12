use std::path::Path;

use crate::error::AppResult;

use super::super::text;

pub fn extract(path: &Path) -> AppResult<String> {
    let opened = text::open_text(path).map_err(|e| {
        let label = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("(unknown)");
        tracing::warn!(
            target: "documents",
            "index markdown extract failed: file={label} err={e}"
        );
        e
    })?;
    Ok(opened.content)
}
