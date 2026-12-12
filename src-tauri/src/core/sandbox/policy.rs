use std::path::Path;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone)]
pub struct PolicyViolation {
    pub message: String,
}

const BLOCKED_SEGMENTS: &[&str] = &[".git", "node_modules", "__pycache__", ".svn"];

const DENY_WRITE_EXTENSIONS: &[&str] = &[".env", ".pem", ".key", ".p12", ".pfx"];

/// Check whether reading `path` is allowed.
pub fn check_read_policy(path: &Path) -> AppResult<()> {
    if path_has_blocked_segment(path) {
        tracing::warn!(
            target: "sandbox",
            "read policy denied (blocked segment): path={}",
            path.display()
        );
        return Err(AppError::PermissionDenied(format!(
            "reading blocked path: {}",
            path.display()
        )));
    }
    Ok(())
}

/// Check whether writing `path` is allowed.
pub fn check_write_policy(path: &Path, create: bool) -> AppResult<()> {
    check_read_policy(path)?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();

    if file_name.starts_with('.') && file_name != ".gitkeep" {
        tracing::warn!(
            target: "sandbox",
            "write policy denied (hidden file): path={}",
            path.display()
        );
        return Err(AppError::PermissionDenied(format!(
            "writing hidden file denied: {}",
            path.display()
        )));
    }

    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let dotted = format!(".{}", ext.to_ascii_lowercase());
        if DENY_WRITE_EXTENSIONS.iter().any(|&d| d == dotted) {
            tracing::warn!(
                target: "sandbox",
                "write policy denied (sensitive extension): path={}",
                path.display()
            );
            return Err(AppError::PermissionDenied(format!(
                "writing sensitive file type denied: {}",
                path.display()
            )));
        }
    }

    if create {
        if let Some(parent) = path.parent() {
            if !parent.exists() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    AppError::io(format!("cannot create parent dirs: {}", e))
                })?;
            }
        }
    }

    Ok(())
}

fn path_has_blocked_segment(path: &Path) -> bool {
    path.components().any(|c| {
        if let std::path::Component::Normal(name) = c {
            let s = name.to_string_lossy();
            BLOCKED_SEGMENTS.iter().any(|&blocked| s == blocked)
        } else {
            false
        }
    })
}
