//! Unified structured log formatting and file writing.
//!
//! Both frontend IPC logs and backend `tracing` events are written in the same
//! line format:
//! `2026-07-05T15:30:00.123Z INFO frontend DocModel File saved | data={"path":"a.md"}`

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use serde::Deserialize;
use serde_json::{Map, Value};
use tracing::field::{Field, Visit};
use tracing_appender::non_blocking::NonBlocking;
use tracing_subscriber::fmt::format::{FormatEvent, FormatFields, Writer};
use tracing_subscriber::fmt::FmtContext;
use tracing_subscriber::registry::LookupSpan;

// ── Constants ─────────────────────────────────────────────────────

pub const RETENTION_DAYS: u64 = 14;
pub const MAX_TOTAL_BYTES: u64 = 100 * 1024 * 1024; // 100 MB

// ── Global state ──────────────────────────────────────────────────

static LOG_DIR: OnceLock<PathBuf> = OnceLock::new();
static FILE_WRITER: OnceLock<Arc<Mutex<Option<NonBlocking>>>> = OnceLock::new();

pub fn set_log_dir(dir: PathBuf) {
    let _ = LOG_DIR.set(dir);
}

pub fn get_log_dir() -> Option<PathBuf> {
    LOG_DIR.get().cloned()
}

pub fn set_file_writer(writer: NonBlocking) {
    let _ = FILE_WRITER.set(Arc::new(Mutex::new(Some(writer))));
}

fn file_writer() -> Option<Arc<Mutex<Option<NonBlocking>>>> {
    FILE_WRITER.get().cloned()
}

/// Public accessor for the tracing file bridge.
pub fn file_writer_bridge() -> Option<Arc<Mutex<Option<NonBlocking>>>> {
    file_writer()
}

// ── Structured entry ──────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct StructuredLogEntry {
    pub timestamp: String,
    pub level: String,
    pub source: String,
    pub module: String,
    pub message: String,
    pub data: Option<String>,
    pub file_line: Option<String>,
}

/// Frontend IPC log payload (matches TypeScript `LogEntry`).
#[derive(Debug, Deserialize)]
pub struct IpcLogEntry {
    pub level: String,
    pub module: String,
    pub message: String,
    pub data: Option<String>,
    pub timestamp: String,
    pub source: Option<String>,
}

// ── Formatting ────────────────────────────────────────────────────

pub fn iso_timestamp_now() -> String {
    // RFC 3339 / ISO-8601 UTC without external crates
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs();
    let millis = now.subsec_millis();
    let days = secs / 86400;
    let time_of_day = secs % 86400;
    let hours = time_of_day / 3600;
    let minutes = (time_of_day % 3600) / 60;
    let seconds = time_of_day % 60;

    // Days since Unix epoch to Y-M-D (algorithm from Howard Hinnant)
    let z = days + 719468;
    let era = z / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}T{hours:02}:{minutes:02}:{seconds:02}.{millis:03}Z")
}

/// Redact sensitive fields from JSON log data (simple key-based masking).
pub fn redact_sensitive(data: &str) -> String {
    let mut result = data.to_string();
    for key in [
        "apiKey",
        "api_key",
        "password",
        "token",
        "secret",
        "authorization",
        "Authorization",
        "accessToken",
        "refreshToken",
    ] {
        for pattern in [format!(r#""{key}":""#), format!(r#""{key}": ""#)] {
            let mut search_from = 0;
            while let Some(rel) = result[search_from..].find(&pattern) {
                let start = search_from + rel;
                let value_start = start + pattern.len();
                if let Some(end_rel) = result[value_start..].find('"') {
                    let end = value_start + end_rel;
                    result.replace_range(value_start..end, "[REDACTED]");
                    search_from = value_start + "[REDACTED]".len();
                } else {
                    break;
                }
            }
        }
    }
    result
}

pub fn format_log_line(entry: &StructuredLogEntry) -> String {
    let level = entry.level.to_uppercase();
    let mut line = format!(
        "{} {} {} {} {}",
        entry.timestamp, level, entry.source, entry.module, entry.message
    );
    if let Some(ref data) = entry.data {
        let trimmed = data.trim();
        if !trimmed.is_empty() {
            let redacted = redact_sensitive(trimmed);
            line.push_str(&format!(" | data={redacted}"));
        }
    }
    if let Some(ref fl) = entry.file_line {
        line.push_str(&format!(" | file={fl}"));
    }
    line.push('\n');
    line
}

pub fn write_structured_log(entry: StructuredLogEntry) {
    let line = format_log_line(&entry);
    if let Some(writer_arc) = file_writer() {
        if let Ok(mut guard) = writer_arc.lock() {
            if let Some(ref mut w) = *guard {
                let _ = w.write_all(line.as_bytes());
                let _ = w.flush();
            }
        }
    }
}

pub fn write_ipc_log(entry: IpcLogEntry) {
    let structured = StructuredLogEntry {
        timestamp: if entry.timestamp.is_empty() {
            iso_timestamp_now()
        } else {
            entry.timestamp
        },
        level: entry.level.to_lowercase(),
        source: entry.source.unwrap_or_else(|| "frontend".to_string()),
        module: entry.module,
        message: entry.message,
        data: entry.data,
        file_line: None,
    };
    write_structured_log(structured);
}

pub fn flush_file_writer() {
    if let Some(writer_arc) = file_writer() {
        if let Ok(mut guard) = writer_arc.lock() {
            if let Some(ref mut w) = *guard {
                let _ = w.flush();
            }
        }
    }
}

// ── Tracing unified file format ───────────────────────────────────

/// Collect tracing event fields; `message` becomes the log line text, rest → JSON data.
struct FieldCollector {
    message: Option<String>,
    fields: Map<String, Value>,
}

impl FieldCollector {
    fn new() -> Self {
        Self {
            message: None,
            fields: Map::new(),
        }
    }

    fn insert(&mut self, name: &str, value: Value) {
        if name == "message" {
            if let Value::String(s) = value {
                self.message = Some(s);
            }
            return;
        }
        self.fields.insert(name.to_string(), value);
    }
}

impl Visit for FieldCollector {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        self.insert(field.name(), Value::String(format!("{value:?}")));
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        self.insert(field.name(), Value::String(value.to_string()));
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.insert(field.name(), Value::Number(value.into()));
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.insert(field.name(), Value::Number(value.into()));
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.insert(field.name(), Value::Bool(value));
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        if let Some(n) = serde_json::Number::from_f64(value) {
            self.insert(field.name(), Value::Number(n));
        }
    }
}

fn build_tracing_data_json(collector: &FieldCollector) -> Option<String> {
    let mut map = collector.fields.clone();
    if let Some(session_id) = crate::log_state::get_frontend_session_id() {
        map.insert("sessionId".to_string(), Value::String(session_id));
    }
    if map.is_empty() {
        return None;
    }
    serde_json::to_string(&Value::Object(map)).ok()
}

pub struct UnifiedFileFormat;

impl<S, N> FormatEvent<S, N> for UnifiedFileFormat
where
    S: tracing::Subscriber + for<'a> LookupSpan<'a>,
    N: for<'a> FormatFields<'a> + 'static,
{
    fn format_event(
        &self,
        ctx: &FmtContext<'_, S, N>,
        mut writer: Writer<'_>,
        event: &tracing::Event<'_>,
    ) -> std::fmt::Result {
        let meta = event.metadata();
        let level = meta.level().as_str().to_uppercase();
        let module = meta.target();
        let timestamp = iso_timestamp_now();

        let mut collector = FieldCollector::new();
        event.record(&mut collector);

        let message = collector
            .message
            .clone()
            .unwrap_or_else(|| meta.name().to_string());

        let file_line = meta
            .file()
            .zip(meta.line())
            .map(|(f, l)| format!("{f}:{l}"));

        let data = build_tracing_data_json(&collector);

        let line = format_log_line(&StructuredLogEntry {
            timestamp,
            level,
            source: "backend".to_string(),
            module: module.to_string(),
            message,
            data,
            file_line,
        });

        write!(writer, "{line}")
    }
}

// ── Retention ─────────────────────────────────────────────────────

pub fn prune_old_logs(log_dir: &Path) -> std::io::Result<usize> {
    if !log_dir.exists() {
        return Ok(0);
    }

    let cutoff =
        std::time::SystemTime::now() - std::time::Duration::from_secs(RETENTION_DAYS * 86400);

    let mut removed = 0usize;
    let mut entries: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();

    for entry in std::fs::read_dir(log_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !is_app_log_file(name) {
            continue;
        }
        let meta = entry.metadata()?;
        let modified = meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH);
        let size = meta.len();
        entries.push((path, size, modified));
    }

    // Remove files older than retention period
    for (path, _, modified) in &entries {
        if *modified < cutoff && std::fs::remove_file(path).is_ok() {
            removed += 1;
        }
    }

    // Re-scan remaining and enforce total size cap
    let mut remaining: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    for entry in std::fs::read_dir(log_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !is_app_log_file(name) {
            continue;
        }
        let meta = entry.metadata()?;
        remaining.push((
            path,
            meta.len(),
            meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH),
        ));
    }

    let total: u64 = remaining.iter().map(|(_, s, _)| s).sum();
    if total > MAX_TOTAL_BYTES {
        remaining.sort_by_key(|(_, _, m)| *m);
        let mut freed = 0u64;
        for (path, size, _) in remaining {
            if total - freed <= MAX_TOTAL_BYTES {
                break;
            }
            if std::fs::remove_file(&path).is_ok() {
                freed += size;
                removed += 1;
            }
        }
    }

    Ok(removed)
}

pub fn is_app_log_file(name: &str) -> bool {
    (name.starts_with("app.") && name.ends_with(".log"))
        || name == "app.log"
        || name.starts_with("app.log.")
}

/// Returns true when a unified log line records a backend panic.
fn is_panic_log_line(line: &str) -> bool {
    let mut parts = line.splitn(5, ' ');
    let _timestamp = parts.next();
    let level = parts.next();
    let _source = parts.next();
    let module = parts.next();
    let message = parts.next().map(|rest| rest.split(" |").next().unwrap_or(rest));

    if level != Some("ERROR") {
        return false;
    }
    if module == Some("panic") {
        return true;
    }
    message == Some("backend panic")
}

/// Collect recent panic lines from log files for diagnostics export.
pub fn collect_panic_excerpt(log_dir: &Path, max_lines: usize) -> Vec<String> {
    let mut lines = Vec::new();
    if !log_dir.exists() || max_lines == 0 {
        return lines;
    }

    let mut files: Vec<PathBuf> = Vec::new();
    for entry in std::fs::read_dir(log_dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_file() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if is_app_log_file(name) {
                files.push(path);
            }
        }
    }
    files.sort();

    for path in files.iter().rev() {
        if let Ok(content) = std::fs::read_to_string(path) {
            for line in content.lines().rev() {
                if is_panic_log_line(line) {
                    lines.push(line.to_string());
                    if lines.len() >= max_lines {
                        return lines;
                    }
                }
            }
        }
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_log_line_includes_fields() {
        let line = format_log_line(&StructuredLogEntry {
            timestamp: "2026-07-05T15:30:00.123Z".to_string(),
            level: "info".to_string(),
            source: "frontend".to_string(),
            module: "DocModel".to_string(),
            message: "File saved".to_string(),
            data: Some(r#"{"path":"a.md"}"#.to_string()),
            file_line: None,
        });
        assert!(line.contains("INFO frontend DocModel File saved"));
        assert!(line.contains(r#"data={"path":"a.md"}"#));
    }

    #[test]
    fn redact_sensitive_masks_keys() {
        let input = r#"{"apiKey":"sk-secret","path":"a.md"}"#;
        let out = redact_sensitive(input);
        assert!(out.contains("[REDACTED]"));
        assert!(!out.contains("sk-secret"));
    }

    #[test]
    fn iso_timestamp_ends_with_z() {
        let ts = iso_timestamp_now();
        assert!(ts.ends_with('Z'));
        assert!(ts.contains('T'));
    }

    #[test]
    fn is_panic_log_line_matches_unified_format() {
        let panic_line =
            "2026-07-05T15:30:00.123Z ERROR backend panic backend panic | data={\"location\":\"main.rs:1\"}";
        assert!(is_panic_log_line(panic_line));
        assert!(!is_panic_log_line(
            "2026-07-05T15:30:00.123Z INFO backend fs File opened"
        ));
        assert!(!is_panic_log_line(
            "2026-07-05T15:30:00.123Z ERROR backend Logging Log level changed"
        ));
    }

    #[test]
    fn is_app_log_file_matches_new_and_legacy_names() {
        assert!(is_app_log_file("app.2026-07-05.log"));
        assert!(is_app_log_file("app.log.2026-07-05"));
        assert!(is_app_log_file("app.log"));
        assert!(!is_app_log_file("combined.log"));
        assert!(!is_app_log_file("other.txt"));
    }

    #[test]
    fn prune_old_logs_removes_expired_files() {
        use std::fs::File;
        use std::io::Write;
        use std::time::{Duration, SystemTime};

        let dir = tempfile::tempdir().expect("tempdir");
        let log_dir = dir.path();
        let stale = SystemTime::now() - Duration::from_secs(RETENTION_DAYS * 86400 + 3600);

        let new_path = log_dir.join("app.2000-01-01.log");
        let mut new_file = File::create(&new_path).expect("create new-format log");
        writeln!(new_file, "stale new-format log").expect("write log");
        new_file.set_modified(stale).expect("set modified");

        let legacy_path = log_dir.join("app.log.2000-01-02");
        let mut legacy_file = File::create(&legacy_path).expect("create legacy log");
        writeln!(legacy_file, "stale legacy log").expect("write log");
        legacy_file.set_modified(stale).expect("set modified");

        let fresh_path = log_dir.join("app.2026-07-05.log");
        File::create(&fresh_path)
            .expect("create fresh log")
            .write_all(b"fresh log line\n")
            .expect("write fresh");

        let removed = prune_old_logs(log_dir).expect("prune");
        assert!(removed >= 2, "expected stale new and legacy logs removed");
        assert!(!new_path.exists(), "stale new-format log should be deleted");
        assert!(!legacy_path.exists(), "stale legacy log should be deleted");
        assert!(fresh_path.exists(), "fresh log should remain");
    }
}
