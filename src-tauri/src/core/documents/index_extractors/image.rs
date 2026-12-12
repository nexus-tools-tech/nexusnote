use std::path::Path;

use crate::error::AppResult;

use super::super::text;

/// Images contribute no FTS text in MVP (filename search only), except SVG source.
pub fn extract(path: &Path) -> AppResult<String> {
    let is_svg = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("svg"))
        .unwrap_or(false);
    if is_svg {
        let opened = text::open_text(path).map_err(|e| {
            let label = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("(unknown)");
            tracing::warn!(
                target: "documents",
                "index svg extract failed: file={label} err={e}"
            );
            e
        })?;
        return Ok(opened.content);
    }
    Ok(String::new())
}
