use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

static SESSION_SNAPSHOTS: OnceLock<Mutex<HashMap<String, Vec<SessionSnapshotRecord>>>> =
    OnceLock::new();

#[derive(Debug, Clone)]
pub struct SessionSnapshotRecord {
    pub path: String,
    pub snapshot_id: i64,
    pub content: String,
}

fn store() -> &'static Mutex<HashMap<String, Vec<SessionSnapshotRecord>>> {
    SESSION_SNAPSHOTS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn path_label(path: &str) -> &str {
    std::path::Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("(unknown)")
}

pub fn record_snapshot(session_id: &str, path: String, snapshot_id: i64, content: String) {
    tracing::info!(
        target: "agent",
        "record_snapshot: session_id={session_id} snapshot_id={snapshot_id} file={}",
        path_label(&path)
    );
    let mut map = store().lock().unwrap();
    map.entry(session_id.to_string())
        .or_default()
        .push(SessionSnapshotRecord {
            path,
            snapshot_id,
            content,
        });
}

pub fn revert_session(session_id: &str) -> Result<Vec<String>, String> {
    tracing::info!(target: "agent", "revert_session: session_id={session_id}");
    let mut map = store().lock().unwrap();
    let records = map.remove(session_id).unwrap_or_default();
    let mut reverted_paths: Vec<String> = Vec::new();
    for record in records.iter().rev() {
        let label = path_label(&record.path);
        if let Some(parent) = std::path::Path::new(&record.path).parent() {
            if !parent.exists() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        if record.content.is_empty() && std::path::Path::new(&record.path).exists() {
            std::fs::remove_file(&record.path).map_err(|e| {
                tracing::warn!(
                    target: "agent",
                    "revert_session: delete failed session_id={session_id} file={label} err={e}"
                );
                format!("revert failed for {label}: {e}")
            })?;
        } else {
            std::fs::write(&record.path, &record.content).map_err(|e| {
                tracing::warn!(
                    target: "agent",
                    "revert_session: write failed session_id={session_id} file={label} err={e}"
                );
                format!("revert failed for {label}: {e}")
            })?;
        }
        if !reverted_paths.contains(&record.path) {
            reverted_paths.push(record.path.clone());
        }
    }
    tracing::info!(
        target: "agent",
        "revert_session: session_id={session_id} restored={}",
        reverted_paths.len()
    );
    Ok(reverted_paths)
}

pub fn clear_session(session_id: &str) {
    tracing::info!(target: "agent", "clear_session: session_id={session_id}");
    let mut map = store().lock().unwrap();
    map.remove(session_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn revert_restores_absolute_paths() {
        clear_session("test-session");
        let dir = TempDir::new().unwrap();
        let file_path = dir.path().join("note.md");
        fs::write(&file_path, "original").unwrap();

        record_snapshot(
            "test-session",
            file_path.to_string_lossy().to_string(),
            1,
            "original".to_string(),
        );

        fs::write(&file_path, "modified").unwrap();
        let count = revert_session("test-session").unwrap().len();
        assert_eq!(count, 1);
        assert_eq!(fs::read_to_string(&file_path).unwrap(), "original");
    }
}
