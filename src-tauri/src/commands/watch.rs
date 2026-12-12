use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

use crate::core::atomic_write;
use crate::error::{AppError, AppResult};

/// Windows-compatible path normalization key for hashing and deduplication.
pub fn normalize_path_key(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    let cleaned = s.strip_prefix(r"\\?\").unwrap_or(&s);
    cleaned.replace('/', "\\").to_lowercase()
}

pub struct WatchManagerState {
    pub dir_watchers: HashMap<String, RecommendedWatcher>,
    pub workspace_watch_roots: HashSet<String>,
    pub open_file_targets: HashMap<String, (PathBuf, String)>,
    pub self_saved: HashMap<String, (String, Instant)>,
}

static WATCH_STATE: LazyLock<Mutex<WatchManagerState>> = LazyLock::new(|| {
    Mutex::new(WatchManagerState {
        dir_watchers: HashMap::new(),
        workspace_watch_roots: HashSet::new(),
        open_file_targets: HashMap::new(),
        self_saved: HashMap::new(),
    })
});

struct DebounceTarget {
    path_buf: PathBuf,
    original_path_str: String,
    deadline: Instant,
    app: AppHandle,
}

enum DebounceMsg {
    Event {
        key: String,
        path_buf: PathBuf,
        original_path_str: String,
        app: AppHandle,
    },
}

static DEBOUNCE_TX: LazyLock<Mutex<Option<Sender<DebounceMsg>>>> =
    LazyLock::new(|| Mutex::new(None));

const DEBOUNCE_COALESCE_MS: u64 = 200;

fn ensure_debouncer_started() {
    let mut guard = match DEBOUNCE_TX.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };

    if guard.is_some() {
        return;
    }

    let (tx, rx): (Sender<DebounceMsg>, Receiver<DebounceMsg>) = channel();
    *guard = Some(tx);

    std::thread::Builder::new()
        .name("nexus-file-watch-debouncer".into())
        .spawn(move || run_debouncer_loop(rx))
        .ok();
}

fn run_debouncer_loop(rx: Receiver<DebounceMsg>) {
    let mut pending: HashMap<String, DebounceTarget> = HashMap::new();

    loop {
        let timeout = if pending.is_empty() {
            None
        } else {
            let earliest = pending.values().map(|t| t.deadline).min();
            earliest.map(|e| e.saturating_duration_since(Instant::now()))
        };

        let msg_res = match timeout {
            None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(wait_dur) => rx.recv_timeout(wait_dur),
        };

        match msg_res {
            Ok(DebounceMsg::Event {
                key,
                path_buf,
                original_path_str,
                app,
            }) => {
                let deadline = Instant::now() + Duration::from_millis(DEBOUNCE_COALESCE_MS);
                pending.insert(
                    key,
                    DebounceTarget {
                        path_buf,
                        original_path_str,
                        deadline,
                        app,
                    },
                );
            }
            Err(RecvTimeoutError::Timeout) => {
                // Fire expired events
                let now = Instant::now();
                let expired_keys: Vec<String> = pending
                    .iter()
                    .filter(|(_, target)| target.deadline <= now)
                    .map(|(k, _)| k.clone())
                    .collect();

                for key in expired_keys {
                    if let Some(target) = pending.remove(&key) {
                        process_debounced_event(&key, target);
                    }
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                break;
            }
        }
    }
}

fn is_internal_save_suppressed(key: &str, path_buf: &Path) -> bool {
    let mut state = match WATCH_STATE.lock() {
        Ok(s) => s,
        Err(poisoned) => poisoned.into_inner(),
    };

    let now = Instant::now();
    state
        .self_saved
        .retain(|_, (_, saved_at)| now.duration_since(*saved_at) < Duration::from_millis(3000));

    if let Some((saved_hash, saved_at)) = state.self_saved.get(key) {
        if now.duration_since(*saved_at) < Duration::from_millis(1500) {
            if let Ok(current_hash) = atomic_write::compute_document_watch_hash(path_buf) {
                if current_hash == *saved_hash {
                    tracing::debug!(target: "watch", "Suppressed self-save watch event for {}", key);
                    return true;
                }
            }
        }
    }
    false
}

fn process_debounced_event(key: &str, target: DebounceTarget) {
    if !target.path_buf.exists() {
        tracing::info!(target: "watch", "File deleted externally: {}", target.original_path_str);
        let _ = target.app.emit(
            "file-changed",
            serde_json::json!({
                "path": &target.original_path_str,
                "externalHash": "",
                "externalMtime": 0,
            }),
        );
        return;
    }

    if is_internal_save_suppressed(key, &target.path_buf) {
        return;
    }

    match atomic_write::compute_document_watch_hash(&target.path_buf) {
        Ok(hash) => {
            let mtime = atomic_write::read_file_meta_fast(&target.path_buf)
                .map(|(_, m)| m)
                .unwrap_or(0);

            tracing::debug!(
                target: "watch",
                "Emitting file-changed: {} (hash={}, mtime={})",
                target.original_path_str,
                hash,
                mtime
            );

            let _ = target.app.emit(
                "file-changed",
                serde_json::json!({
                    "path": &target.original_path_str,
                    "externalHash": hash,
                    "externalMtime": mtime,
                }),
            );
        }
        Err(e) => {
            tracing::warn!(
                target: "watch",
                "File change detected but compute hash failed for {}: {:?}",
                target.original_path_str,
                e
            );
        }
    }
}

pub(crate) fn record_internal_save(path: &str, hash: &str) {
    let key = normalize_path_key(Path::new(path));
    let mut state = match WATCH_STATE.lock() {
        Ok(s) => s,
        Err(poisoned) => poisoned.into_inner(),
    };
    let now = Instant::now();
    state
        .self_saved
        .retain(|_, (_, saved_at)| now.duration_since(*saved_at) < Duration::from_millis(3000));
    state.self_saved.insert(key, (hash.to_string(), now));
}

fn create_dir_watcher(dir_path: PathBuf, app: AppHandle) -> AppResult<RecommendedWatcher> {
    ensure_debouncer_started();
    let app_clone = app.clone();

    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let event = match res {
            Ok(e) => e,
            Err(_) => return,
        };

        for path in event.paths {
            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                if file_name.starts_with(".tmp")
                    || file_name.ends_with(".tmp")
                    || file_name.starts_with('~')
                {
                    continue;
                }
            }
            if path.is_dir() {
                continue;
            }

            let norm_key = normalize_path_key(&path);
            let should_watch = {
                let state = match WATCH_STATE.lock() {
                    Ok(s) => s,
                    Err(poisoned) => poisoned.into_inner(),
                };

                if let Some((_, orig)) = state.open_file_targets.get(&norm_key) {
                    Some((norm_key.clone(), path.clone(), orig.clone()))
                } else if let Some(parent) = path.parent() {
                    let parent_key = normalize_path_key(parent);
                    if state.workspace_watch_roots.contains(&parent_key) {
                        Some((norm_key.clone(), path.clone(), path.to_string_lossy().to_string()))
                    } else {
                        None
                    }
                } else {
                    None
                }
            };

            if let Some((key, target_buf, orig_str)) = should_watch {
                let guard = match DEBOUNCE_TX.lock() {
                    Ok(g) => g,
                    Err(poisoned) => poisoned.into_inner(),
                };
                if let Some(tx) = guard.as_ref() {
                    let _ = tx.send(DebounceMsg::Event {
                        key,
                        path_buf: target_buf,
                        original_path_str: orig_str,
                        app: app_clone.clone(),
                    });
                }
            }
        }
    })?;

    watcher.configure(Config::default().with_poll_interval(Duration::from_secs(2)))?;
    watcher.watch(&dir_path, RecursiveMode::NonRecursive)?;
    Ok(watcher)
}

/// Start watching a file path or directory for external changes.
#[tauri::command]
pub fn watch_path(app: AppHandle, path: &str) -> AppResult<()> {
    tracing::info!(target: "watch", "Started watching path: {}", path);
    ensure_debouncer_started();

    let path_buf = PathBuf::from(path);
    if !path_buf.exists() {
        return Ok(());
    }

    let mut state = match WATCH_STATE.lock() {
        Ok(s) => s,
        Err(poisoned) => poisoned.into_inner(),
    };

    if path_buf.is_dir() {
        let dir_key = normalize_path_key(&path_buf);
        state.workspace_watch_roots.insert(dir_key.clone());
        if !state.dir_watchers.contains_key(&dir_key) {
            let watcher = create_dir_watcher(path_buf, app)?;
            state.dir_watchers.insert(dir_key, watcher);
        }
    } else {
        let file_key = normalize_path_key(&path_buf);
        state
            .open_file_targets
            .insert(file_key, (path_buf.clone(), path.to_string()));
        if let Some(parent) = path_buf.parent() {
            let parent_key = normalize_path_key(parent);
            if !state.dir_watchers.contains_key(&parent_key) {
                let watcher = create_dir_watcher(parent.to_path_buf(), app)?;
                state.dir_watchers.insert(parent_key, watcher);
            }
        }
    }

    Ok(())
}

/// Stop watching a path.
#[tauri::command]
pub fn unwatch_path(path: &str) -> AppResult<()> {
    tracing::info!(target: "watch", "Stopped watching path: {}", path);
    let path_buf = PathBuf::from(path);
    let key = normalize_path_key(&path_buf);

    let mut state = match WATCH_STATE.lock() {
        Ok(s) => s,
        Err(poisoned) => poisoned.into_inner(),
    };

    state.workspace_watch_roots.remove(&key);
    state.open_file_targets.remove(&key);
    state.dir_watchers.remove(&key);

    Ok(())
}

/// Synchronize the list of all open file paths from frontend tabs.
/// Ensures all parent directories are watched and stale directory watchers are released.
#[tauri::command]
pub fn sync_open_file_watches(app: AppHandle, paths: Vec<String>) -> AppResult<()> {
    ensure_debouncer_started();
    let mut state = match WATCH_STATE.lock() {
        Ok(s) => s,
        Err(poisoned) => poisoned.into_inner(),
    };

    state.open_file_targets.clear();
    let mut dirs_to_watch: Vec<PathBuf> = Vec::new();

    for p in paths {
        let pb = PathBuf::from(&p);
        let key = normalize_path_key(&pb);
        state.open_file_targets.insert(key, (pb.clone(), p.clone()));

        if let Some(parent) = pb.parent() {
            if parent.exists() && parent.is_dir() {
                let parent_key = normalize_path_key(parent);
                if !state.dir_watchers.contains_key(&parent_key) {
                    dirs_to_watch.push(parent.to_path_buf());
                }
            }
        }
    }

    for dir in dirs_to_watch {
        let dir_key = normalize_path_key(&dir);
        if !state.dir_watchers.contains_key(&dir_key) {
            match create_dir_watcher(dir.clone(), app.clone()) {
                Ok(w) => {
                    tracing::info!(target: "watch", "Started watching parent dir: {:?}", dir);
                    state.dir_watchers.insert(dir_key, w);
                }
                Err(e) => {
                    tracing::warn!(
                        target: "watch",
                        "Failed to watch parent dir {:?}: {:?}",
                        dir,
                        e
                    );
                }
            }
        }
    }

    let mut needed_dirs: HashSet<String> = HashSet::new();
    for root in &state.workspace_watch_roots {
        needed_dirs.insert(root.clone());
    }
    for (pb, _) in state.open_file_targets.values() {
        if let Some(parent) = pb.parent() {
            needed_dirs.insert(normalize_path_key(parent));
        }
    }

    state.dir_watchers.retain(|k, _| needed_dirs.contains(k));

    Ok(())
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedFileCheckInput {
    pub path: String,
    pub known_hash: String,
    pub known_mtime_ms: Option<u64>,
    pub known_size: Option<u64>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedFileStatus {
    pub path: String,
    pub exists: bool,
    pub changed: bool,
    pub external_hash: String,
    pub external_mtime_ms: u64,
    pub size: u64,
}

/// Fallback batch check for watched files (used on window focus / tab switch).
#[tauri::command]
pub async fn check_watched_files(
    files: Vec<WatchedFileCheckInput>,
) -> AppResult<Vec<WatchedFileStatus>> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut results = Vec::with_capacity(files.len());
        for item in files {
            let path = PathBuf::from(&item.path);
            if !path.exists() {
                results.push(WatchedFileStatus {
                    path: item.path,
                    exists: false,
                    changed: true,
                    external_hash: String::new(),
                    external_mtime_ms: 0,
                    size: 0,
                });
                continue;
            }

            match atomic_write::read_file_meta_fast(&path) {
                Ok((size, mtime_ms)) => {
                    let mtime_matches = item.known_mtime_ms.map_or(false, |m| m == mtime_ms);
                    let size_matches = item.known_size.map_or(false, |s| s == size);

                    if mtime_matches && size_matches && !item.known_hash.is_empty() {
                        results.push(WatchedFileStatus {
                            path: item.path,
                            exists: true,
                            changed: false,
                            external_hash: item.known_hash,
                            external_mtime_ms: mtime_ms,
                            size,
                        });
                        continue;
                    }

                    match atomic_write::compute_document_watch_hash(&path) {
                        Ok(hash) => {
                            let changed = hash != item.known_hash;
                            results.push(WatchedFileStatus {
                                path: item.path,
                                exists: true,
                                changed,
                                external_hash: hash,
                                external_mtime_ms: mtime_ms,
                                size,
                            });
                        }
                        Err(e) => {
                            tracing::warn!(
                                target: "watch",
                                "check_watched_files hash error for {}: {:?}",
                                item.path,
                                e
                            );
                            results.push(WatchedFileStatus {
                                path: item.path,
                                exists: true,
                                changed: false,
                                external_hash: item.known_hash,
                                external_mtime_ms: mtime_ms,
                                size,
                            });
                        }
                    }
                }
                Err(_) => {
                    results.push(WatchedFileStatus {
                        path: item.path,
                        exists: false,
                        changed: true,
                        external_hash: String::new(),
                        external_mtime_ms: 0,
                        size: 0,
                    });
                }
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| AppError::Internal(format!("check_watched_files failed: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_path_key() {
        let p1 = Path::new(r"C:\Users\Admin\Desktop\Test.md");
        let p2 = Path::new("c:/users/admin/desktop/test.md");
        assert_eq!(normalize_path_key(p1), normalize_path_key(p2));

        let verbatim = Path::new(r"\\?\C:\Folder\Doc.txt");
        assert_eq!(normalize_path_key(verbatim), r"c:\folder\doc.txt");
    }

    #[test]
    fn test_internal_save_suppression() {
        let dir = tempfile::tempdir().unwrap();
        let file_path = dir.path().join("suppress.md");
        std::fs::write(&file_path, "hello world").unwrap();

        let hash = atomic_write::compute_document_watch_hash(&file_path).unwrap();
        let path_str = file_path.to_string_lossy().to_string();
        record_internal_save(&path_str, &hash);

        let key = normalize_path_key(&file_path);
        assert!(is_internal_save_suppressed(&key, &file_path));

        // Different content should not be suppressed
        std::fs::write(&file_path, "modified content").unwrap();
        assert!(!is_internal_save_suppressed(&key, &file_path));
    }
}
