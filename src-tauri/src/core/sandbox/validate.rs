use std::path::{Component, Path, PathBuf};

use crate::error::{AppError, AppResult};

/// Resolve `input` relative to `workspace_root` and ensure it stays inside the workspace.
pub fn resolve_path(workspace_root: &str, input: &str) -> AppResult<PathBuf> {
    if workspace_root.trim().is_empty() {
        tracing::warn!(target: "sandbox", "resolve_path: workspace root not set");
        return Err(AppError::Agent("workspace root not set".into()));
    }

    let root = Path::new(workspace_root);
    if !root.is_absolute() {
        tracing::warn!(target: "sandbox", "resolve_path: workspace root not absolute");
        return Err(AppError::Agent("workspace root must be absolute".into()));
    }

    let root_canonical = canonicalize_existing(root)?;

    let candidate = if Path::new(input).is_absolute() {
        normalize_path(Path::new(input))
    } else {
        normalize_path(&root_canonical.join(input))
    };

    let resolved = if candidate.exists() {
        canonicalize_existing(&candidate)?
    } else {
        resolve_nonexistent(&root_canonical, &candidate)?
    };

    if !resolved.starts_with(&root_canonical) {
        tracing::warn!(
            target: "sandbox",
            "resolve_path denied (outside workspace): input={input}"
        );
        return Err(AppError::PermissionDenied(format!(
            "path outside workspace: {}",
            input
        )));
    }

    Ok(resolved)
}

/// Resolve `input` for read operations.
/// Supports absolute paths to existing files on disk, or relative paths within the workspace.
pub fn resolve_read_path(workspace_root: &str, input: &str) -> AppResult<PathBuf> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(AppError::Agent("empty path argument".into()));
    }

    let input_path = Path::new(trimmed);
    if input_path.is_absolute() {
        let candidate = normalize_path(input_path);
        if candidate.exists() {
            return canonicalize_existing(&candidate);
        }
        return Err(AppError::NotFound(format!("file not found: {trimmed}")));
    }

    resolve_path(workspace_root, trimmed)
}

/// Resolve `input` for write/edit operations.
/// Accepts relative paths inside workspace, or absolute paths that either reside inside
/// the workspace or point to existing files.
pub fn resolve_write_path(workspace_root: &str, input: &str) -> AppResult<PathBuf> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(AppError::Agent("empty path argument".into()));
    }

    let input_path = Path::new(trimmed);
    if input_path.is_absolute() {
        let candidate = normalize_path(input_path);
        if !workspace_root.trim().is_empty() {
            let root = Path::new(workspace_root);
            if root.is_absolute() {
                if let Ok(root_canonical) = canonicalize_existing(root) {
                    let resolved = if candidate.exists() {
                        canonicalize_existing(&candidate)?
                    } else {
                        resolve_nonexistent(&root_canonical, &candidate)?
                    };
                    if resolved.starts_with(&root_canonical) {
                        return Ok(resolved);
                    }
                }
            }
        }
        if candidate.exists() {
            return canonicalize_existing(&candidate);
        }
    }

    resolve_path(workspace_root, trimmed)
}

fn normalize_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            _ => out.push(component),
        }
    }
    out
}

fn canonicalize_existing(path: &Path) -> AppResult<PathBuf> {
    path.canonicalize()
        .map_err(|e| AppError::io(format!("cannot canonicalize {}: {}", path.display(), e)))
}

/// For paths that do not exist yet (new file), canonicalize the nearest existing ancestor.
fn resolve_nonexistent(root: &Path, candidate: &Path) -> AppResult<PathBuf> {
    let mut current = candidate.to_path_buf();
    loop {
        if current.exists() {
            return canonicalize_existing(&current).map(|canonical| {
                let suffix = candidate
                    .strip_prefix(&current)
                    .unwrap_or_else(|_| Path::new(""));
                canonical.join(suffix)
            });
        }
        if !current.pop() {
            break;
        }
    }

    if candidate.starts_with(root) {
        Ok(candidate.to_path_buf())
    } else {
        Err(AppError::PermissionDenied(format!(
            "path outside workspace: {}",
            candidate.display()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn resolve_relative_path() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().to_string_lossy().to_string();
        let file = tmp.path().join("notes.md");
        fs::write(&file, "hello").unwrap();

        let resolved = resolve_path(&root, "notes.md").unwrap();
        assert!(resolved.ends_with("notes.md"));
    }

    #[test]
    fn reject_path_traversal() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().to_string_lossy().to_string();
        assert!(resolve_path(&root, "../outside.txt").is_err());
    }

    #[test]
    fn test_resolve_read_path_relative_and_absolute() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().to_string_lossy().to_string();
        let file = tmp.path().join("readme.md");
        fs::write(&file, "hello world").unwrap();

        // Relative read
        let rel = resolve_read_path(&root, "readme.md").unwrap();
        assert!(rel.ends_with("readme.md"));

        // Absolute read
        let abs_str = file.to_string_lossy().to_string();
        let abs = resolve_read_path(&root, &abs_str).unwrap();
        assert!(abs.ends_with("readme.md"));

        // Non-existent read fails
        let missing = tmp.path().join("missing.txt").to_string_lossy().to_string();
        assert!(resolve_read_path(&root, &missing).is_err());
    }
}
