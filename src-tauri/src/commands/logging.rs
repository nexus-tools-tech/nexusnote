//! Tauri commands for unified logging.

use std::io::Write;

use tauri::Manager;

use crate::log_state;
use crate::log_writer::{self, IpcLogEntry};

/// Write a frontend log entry to the unified log file.
#[tauri::command]
pub fn write_log(entry: IpcLogEntry) {
    log_writer::write_ipc_log(entry);
}

/// Batch-write frontend log entries (queue flush from TypeScript).
#[tauri::command]
pub fn write_logs(entries: Vec<IpcLogEntry>) {
    for entry in entries {
        log_writer::write_ipc_log(entry);
    }
}

/// Correlate frontend UserJournal session with backend logs.
#[tauri::command]
pub fn set_log_session_id(session_id: String) {
    log_state::set_frontend_session_id(session_id);
}

/// Return the absolute path to the log directory.
#[tauri::command]
pub fn get_log_dir(app: tauri::AppHandle) -> Result<String, String> {
    if let Some(dir) = log_writer::get_log_dir() {
        return Ok(dir.to_string_lossy().to_string());
    }
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(app_data.join("logs").to_string_lossy().to_string())
}

/// Open the log directory in the system file manager.
#[tauri::command]
pub fn open_log_dir(app: tauri::AppHandle) -> Result<(), String> {
    let dir = get_log_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Update the backend tracing filter at runtime.
#[tauri::command]
pub fn set_log_level(level: String) -> Result<(), String> {
    let level = level.to_lowercase();
    if !matches!(
        level.as_str(),
        "trace" | "debug" | "info" | "warn" | "error"
    ) {
        return Err(format!("Invalid log level: {level}"));
    }
    log_state::reload_filter(&level)?;
    tracing::info!(target: "Logging", "Log level changed to {}", level);
    Ok(())
}

/// Export diagnostics bundle (recent logs + metadata) to app_data/diagnostics/.
#[tauri::command]
pub fn export_diagnostics(
    app: tauri::AppHandle,
    session_id: Option<String>,
    log_level: Option<String>,
    locale: Option<String>,
    workspace_open: Option<bool>,
    webview_user_agent: Option<String>,
    updater_metrics: Option<serde_json::Value>,
) -> Result<String, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let log_dir = app_data.join("logs");
    let diag_root = app_data.join("diagnostics");
    std::fs::create_dir_all(&diag_root).map_err(|e| e.to_string())?;

    let ts = log_writer::iso_timestamp_now().replace(':', "-");
    let bundle_dir = diag_root.join(format!("report-{ts}"));
    std::fs::create_dir_all(&bundle_dir).map_err(|e| e.to_string())?;

    let panic_excerpt = log_writer::collect_panic_excerpt(&log_dir, 20);

    // P3: chat history is NEVER bundled with content — only desensitized counts.
    let chat_history = crate::commands::chat_history::diagnostics_summary_json();
    let meta = serde_json::json!({
        "app": "NexusNote",
        "version": env!("CARGO_PKG_VERSION"),
        "exportedAt": log_writer::iso_timestamp_now(),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "sessionId": session_id.or_else(log_state::get_frontend_session_id),
        "logLevel": log_level,
        "locale": locale,
        "workspaceOpen": workspace_open,
        "webviewUserAgent": webview_user_agent,
        "updaterMetrics": updater_metrics.unwrap_or(serde_json::Value::Null),
        "panicExcerpt": panic_excerpt,
        "chatHistory": chat_history,
    });
    let meta_path = bundle_dir.join("metadata.json");
    std::fs::write(
        &meta_path,
        serde_json::to_string_pretty(&meta).unwrap_or_else(|_| meta.to_string()),
    )
    .map_err(|e| e.to_string())?;

    if log_dir.exists() {
        let cutoff = std::time::SystemTime::now() - std::time::Duration::from_secs(3 * 86400);
        let logs_dest = bundle_dir.join("logs");
        std::fs::create_dir_all(&logs_dest).map_err(|e| e.to_string())?;

        let mut log_files: Vec<std::path::PathBuf> = Vec::new();
        for entry in std::fs::read_dir(&log_dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if !log_writer::is_app_log_file(name) {
                continue;
            }
            let modified = entry
                .metadata()
                .map_err(|e| e.to_string())?
                .modified()
                .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
            if modified < cutoff {
                continue;
            }
            if let Some(name) = path.file_name() {
                std::fs::copy(&path, logs_dest.join(name)).map_err(|e| e.to_string())?;
                log_files.push(logs_dest.join(name));
            }
        }

        log_files.sort();

        let combined_path = bundle_dir.join("combined.log");
        let mut combined = std::fs::File::create(&combined_path).map_err(|e| e.to_string())?;
        for path in log_files {
            if let Ok(content) = std::fs::read(path) {
                let _ = combined.write_all(&content);
            }
        }
    }

    Ok(bundle_dir.to_string_lossy().to_string())
}
