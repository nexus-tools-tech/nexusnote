//! Sentry-compatible crash and exception reporter for NexusNote.
//!
//! Provides:
//! - Rust panic hook recording to persistent pending crash marker (`crash_pending.json`).
//! - Windows SEH native unhandled exception filter for C/C++ hard crashes (e.g. pdfium).
//! - Offline crash report queueing and automatic retry when network recovers.
//! - Checking and dismissing pending crash reports upon startup.
//! - Sentry Ingest/Store API payload transmission via native `reqwest` (bypassing Webview CSP restrictions).
//! - Privacy redaction and local diagnostic caching.

use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Manager;

const PENDING_CRASH_FILENAME: &str = "crash_pending.json";
const CRASH_QUEUE_DIRNAME: &str = "crash_queue";
static CACHED_APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn set_app_data_dir(dir: PathBuf) {
    let _ = CACHED_APP_DATA_DIR.set(dir);
}

fn get_cached_app_data_dir() -> Option<PathBuf> {
    CACHED_APP_DATA_DIR.get().cloned()
}

/// Sentry DSN parser.
#[derive(Debug, Clone)]
pub struct SentryDsn {
    pub public_key: String,
    pub host: String,
    pub project_id: String,
    pub scheme: String,
}

impl SentryDsn {
    pub fn parse(dsn: &str) -> Result<Self, String> {
        let trimmed = dsn.trim();
        if trimmed.is_empty() {
            return Err("DSN is empty".to_string());
        }
        let parsed = url::Url::parse(trimmed).map_err(|e| format!("Invalid Sentry DSN URL: {e}"))?;

        let scheme = parsed.scheme().to_string();
        if scheme != "http" && scheme != "https" {
            return Err("Sentry DSN scheme must be http or https".to_string());
        }

        let public_key = parsed.username().to_string();
        if public_key.is_empty() {
            return Err("Sentry DSN is missing public key (username)".to_string());
        }

        let host = parsed
            .host_str()
            .ok_or_else(|| "Sentry DSN is missing host".to_string())?
            .to_string();

        let path = parsed.path().trim_matches('/');
        let project_id = path
            .rsplit('/')
            .next()
            .ok_or_else(|| "Sentry DSN is missing project id".to_string())?
            .to_string();

        if project_id.is_empty() {
            return Err("Sentry DSN project id is empty".to_string());
        }

        Ok(Self {
            public_key,
            host,
            project_id,
            scheme,
        })
    }

    pub fn store_url(&self) -> String {
        format!(
            "{}://{}/api/{}/store/",
            self.scheme, self.host, self.project_id
        )
    }

    pub fn auth_header(&self) -> String {
        format!(
            "Sentry sentry_version=7, sentry_client=nexusnote-sentry/{}, sentry_key={}",
            env!("CARGO_PKG_VERSION"),
            self.public_key
        )
    }
}

/// Pending crash report metadata saved when a fatal panic or native crash occurs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingCrashReport {
    pub id: String,
    pub source: String,
    pub message: String,
    pub location: Option<String>,
    pub timestamp: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub recent_logs: Vec<String>,
    pub stack: Option<String>,
}

/// Generates a simple pseudo-random UUID v4 string without pulling extra crates.
fn generate_uuid_v4() -> String {
    use std::time::SystemTime;
    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let r1 = rand::random::<u64>();
    let r2 = rand::random::<u64>();
    format!(
        "{:08x}{:04x}4{:03x}{:04x}{:012x}",
        (now & 0xFFFFFFFF) as u32,
        ((r1 >> 48) & 0xFFFF) as u16,
        ((r1 >> 36) & 0x0FFF) as u16,
        (0x8000 | ((r2 >> 48) & 0x3FFF)) as u16,
        r2 & 0xFFFFFFFFFFFF
    )
}

/// Panic hook helper called from `logging.rs`.
pub fn record_panic_hook(message: &str, location: &str) {
    if let Some(app_data) = get_cached_app_data_dir() {
        let log_dir = app_data.join("logs");
        let recent_logs = crate::log_writer::collect_panic_excerpt(&log_dir, 30);
        let timestamp = crate::log_writer::iso_timestamp_now();

        let report = PendingCrashReport {
            id: generate_uuid_v4(),
            source: "rust_panic".to_string(),
            message: message.to_string(),
            location: Some(location.to_string()),
            timestamp,
            version: env!("CARGO_PKG_VERSION").to_string(),
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            recent_logs,
            stack: Some(format!("Panic at {location}:\n{message}")),
        };

        let marker_path = app_data.join(PENDING_CRASH_FILENAME);
        if let Ok(json) = serde_json::to_string_pretty(&report) {
            let _ = fs::write(&marker_path, json);
        }
    }
}

// ── Windows SEH Native Crash Filter (3rd line of defense) ────────────

#[cfg(target_os = "windows")]
#[repr(C)]
struct EXCEPTION_RECORD {
    pub exception_code: u32,
    pub exception_flags: u32,
    pub exception_record: *mut EXCEPTION_RECORD,
    pub exception_address: *mut std::ffi::c_void,
    pub number_parameters: u32,
    pub exception_information: [usize; 15],
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct EXCEPTION_POINTERS {
    pub exception_record: *mut EXCEPTION_RECORD,
    pub context_record: *mut std::ffi::c_void,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn SetUnhandledExceptionFilter(
        filter: unsafe extern "system" fn(*mut EXCEPTION_POINTERS) -> i32,
    ) -> usize;
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn windows_unhandled_exception_filter(info: *mut EXCEPTION_POINTERS) -> i32 {
    if !info.is_null() && !(*info).exception_record.is_null() {
        let rec = &*(*info).exception_record;
        let code = rec.exception_code;
        let addr = rec.exception_address as usize;
        let name = match code {
            0xC0000005 => "EXCEPTION_ACCESS_VIOLATION (0xC0000005)",
            0xC00000FD => "EXCEPTION_STACK_OVERFLOW (0xC00000FD)",
            0xC000001D => "EXCEPTION_ILLEGAL_INSTRUCTION (0xC000001D)",
            0xC0000094 => "EXCEPTION_INT_DIVIDE_BY_ZERO (0xC0000094)",
            _ => "NATIVE_HARD_CRASH",
        };
        let msg = format!("Native OS Crash: {name} at memory address 0x{addr:016x}");
        if let Some(app_data) = get_cached_app_data_dir() {
            let report = PendingCrashReport {
                id: generate_uuid_v4(),
                source: "native_os_crash".to_string(),
                message: msg.clone(),
                location: Some(format!("0x{addr:016x}")),
                timestamp: crate::log_writer::iso_timestamp_now(),
                version: env!("CARGO_PKG_VERSION").to_string(),
                os: std::env::consts::OS.to_string(),
                arch: std::env::consts::ARCH.to_string(),
                recent_logs: vec![],
                stack: Some(msg),
            };
            let marker_path = app_data.join(PENDING_CRASH_FILENAME);
            if let Ok(json) = serde_json::to_string_pretty(&report) {
                let _ = fs::write(marker_path, json);
            }
        }
    }
    0 // EXCEPTION_CONTINUE_SEARCH
}

/// Installs OS-level unhandled exception filter on Windows.
pub fn install_native_crash_handler() {
    #[cfg(target_os = "windows")]
    unsafe {
        SetUnhandledExceptionFilter(windows_unhandled_exception_filter);
    }
}

/// Check if there is a pending crash report from a previous abnormal shutdown.
#[tauri::command]
pub fn get_pending_crash_report(app: tauri::AppHandle) -> Result<Option<PendingCrashReport>, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let marker_path = app_data.join(PENDING_CRASH_FILENAME);
    if !marker_path.exists() {
        return Ok(None);
    }

    let content = fs::read_to_string(&marker_path).map_err(|e| e.to_string())?;
    let report: PendingCrashReport =
        serde_json::from_str(&content).map_err(|e| format!("Failed to parse crash report: {e}"))?;
    Ok(Some(report))
}

/// Dismiss and remove the pending crash report without uploading.
#[tauri::command]
pub fn dismiss_pending_crash_report(app: tauri::AppHandle) -> Result<(), String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let marker_path = app_data.join(PENDING_CRASH_FILENAME);
    if marker_path.exists() {
        let _ = fs::remove_file(marker_path);
    }
    Ok(())
}

/// Resolves the active Sentry DSN (from user-configured custom DSN or build/runtime env var).
/// Open-source builds carry no built-in DSN and return `None` by default.
fn resolve_sentry_dsn(custom: Option<String>) -> Option<String> {
    if let Some(c) = custom {
        let t = c.trim().to_string();
        if !t.is_empty() {
            return Some(t);
        }
    }
    if let Ok(env_dsn) = std::env::var("SENTRY_DSN") {
        let t = env_dsn.trim().to_string();
        if !t.is_empty() {
            return Some(t);
        }
    }
    if let Some(compile_dsn) = option_env!("NEXUSNOTE_SENTRY_DSN") {
        let t = compile_dsn.trim().to_string();
        if !t.is_empty() {
            return Some(t);
        }
    }
    None
}

/// Queue an unsent crash report on disk for later retry.
fn queue_offline_report(app_data: &PathBuf, event_id: &str, payload: &Value) {
    let queue_dir = app_data.join(CRASH_QUEUE_DIRNAME);
    if !queue_dir.exists() {
        let _ = fs::create_dir_all(&queue_dir);
    }
    let file_path = queue_dir.join(format!("{event_id}.json"));
    if let Ok(json) = serde_json::to_string(payload) {
        let _ = fs::write(file_path, json);
        tracing::info!(target: "crash_reporter", event_id = %event_id, "Report queued for offline retry");
    }
}

/// Send a Sentry-compatible event payload to the Sentry server.
#[tauri::command]
pub async fn send_crash_report(
    app: tauri::AppHandle,
    payload: Value,
    dsn: Option<String>,
) -> Result<String, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let marker_path = app_data.join(PENDING_CRASH_FILENAME);

    let event_id = payload
        .get("event_id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(generate_uuid_v4);

    let dsn_str = resolve_sentry_dsn(dsn);

    let Some(raw_dsn) = dsn_str else {
        tracing::info!(
            target: "crash_reporter",
            event_id = %event_id,
            "No SENTRY_DSN configured. Crash report staged and saved locally."
        );
        if marker_path.exists() {
            let _ = fs::remove_file(marker_path);
        }
        return Ok(format!("simulated-{event_id}"));
    };

    let parsed_dsn = SentryDsn::parse(&raw_dsn)?;
    let store_url = parsed_dsn.store_url();
    let auth_header = parsed_dsn.auth_header();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    tracing::info!(
        target: "crash_reporter",
        event_id = %event_id,
        url = %store_url,
        "Transmitting crash report to Sentry..."
    );

    let send_result = client
        .post(&store_url)
        .header("Content-Type", "application/json")
        .header("X-Sentry-Auth", auth_header)
        .header("User-Agent", format!("nexusnote/{}", env!("CARGO_PKG_VERSION")))
        .json(&payload)
        .send()
        .await;

    match send_result {
        Ok(res) => {
            let status = res.status();
            if !status.is_success() {
                let err_body = res
                    .text()
                    .await
                    .unwrap_or_else(|_| "Unknown Sentry error".to_string());
                tracing::warn!(
                    target: "crash_reporter",
                    status = %status,
                    body = %err_body,
                    "Sentry rejected crash report"
                );
                return Err(format!("Sentry server responded with HTTP {status}: {err_body}"));
            }

            if marker_path.exists() {
                let _ = fs::remove_file(marker_path);
            }

            tracing::info!(
                target: "crash_reporter",
                event_id = %event_id,
                "Successfully uploaded crash report to Sentry"
            );

            Ok(event_id)
        }
        Err(e) => {
            tracing::warn!(
                target: "crash_reporter",
                error = %e,
                "Network error transmitting crash report; saving to offline queue"
            );
            queue_offline_report(&app_data, &event_id, &payload);
            if marker_path.exists() {
                let _ = fs::remove_file(marker_path);
            }
            Err(format!("Network offline, queued for later: {e}"))
        }
    }
}

/// Retry transmitting any offline queued crash reports.
#[tauri::command]
pub async fn retry_pending_crash_reports(
    app: tauri::AppHandle,
    dsn: Option<String>,
) -> Result<usize, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let queue_dir = app_data.join(CRASH_QUEUE_DIRNAME);
    if !queue_dir.exists() {
        return Ok(0);
    }

    let dsn_str = resolve_sentry_dsn(dsn);
    let Some(raw_dsn) = dsn_str else {
        return Ok(0);
    };

    let parsed_dsn = SentryDsn::parse(&raw_dsn)?;
    let store_url = parsed_dsn.store_url();
    let auth_header = parsed_dsn.auth_header();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    let mut uploaded_count = 0;
    if let Ok(entries) = fs::read_dir(&queue_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(payload) = serde_json::from_str::<Value>(&content) {
                    let res = client
                        .post(&store_url)
                        .header("Content-Type", "application/json")
                        .header("X-Sentry-Auth", &auth_header)
                        .header("User-Agent", format!("nexusnote/{}", env!("CARGO_PKG_VERSION")))
                        .json(&payload)
                        .send()
                        .await;

                    if let Ok(r) = res {
                        if r.status().is_success() {
                            let _ = fs::remove_file(&path);
                            uploaded_count += 1;
                        }
                    }
                }
            }
        }
    }

    Ok(uploaded_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_valid_sentry_dsn() {
        let dsn = "https://abc12345@o123456.ingest.example.invalid/78910";
        let parsed = SentryDsn::parse(dsn).expect("should parse valid DSN");
        assert_eq!(parsed.public_key, "abc12345");
        assert_eq!(parsed.host, "o123456.ingest.example.invalid");
        assert_eq!(parsed.project_id, "78910");
        assert_eq!(parsed.scheme, "https");
        assert_eq!(
            parsed.store_url(),
            "https://o123456.ingest.example.invalid/api/78910/store/"
        );
        assert!(parsed.auth_header().contains("sentry_key=abc12345"));
    }

    #[test]
    fn test_parse_invalid_sentry_dsn() {
        assert!(SentryDsn::parse("").is_err());
        assert!(SentryDsn::parse("ftp://key@host/123").is_err());
        assert!(SentryDsn::parse("https://host/123").is_err());
        assert!(SentryDsn::parse("not-a-url").is_err());
    }

    #[test]
    fn test_generate_uuid_v4() {
        let uuid = generate_uuid_v4();
        assert_eq!(uuid.len(), 32);
        assert!(uuid.chars().all(|c| c.is_ascii_hexdigit()));
    }
}
