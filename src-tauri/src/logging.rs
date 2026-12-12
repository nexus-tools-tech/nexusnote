//! 统一日志系统（Rust 后端）

use std::path::Path;
use std::sync::Once;

use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::fmt;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{reload, EnvFilter, Registry};

use crate::log_state;
use crate::log_writer::{self, UnifiedFileFormat};

static PANIC_HOOK_INSTALLED: Once = Once::new();

/// Capture backend panics into the unified log file before the default handler runs.
pub fn install_panic_hook() {
    PANIC_HOOK_INSTALLED.call_once(|| {
        let default_hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
                (*s).to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                "unknown panic payload".to_string()
            };
            let location = info
                .location()
                .map(|l| format!("{}:{}", l.file(), l.line()))
                .unwrap_or_else(|| "unknown".to_string());

            tracing::error!(
                target: "panic",
                message = %message,
                location = %location,
                "backend panic"
            );
            log_writer::flush_file_writer();
            crate::commands::crash_reporter::record_panic_hook(&message, &location);
            default_hook(info);
        }));
    });
}

pub fn init(app_data_dir: &Path) -> tracing_appender::non_blocking::WorkerGuard {
    let log_dir = app_data_dir.join("logs");

    if !log_dir.exists() {
        std::fs::create_dir_all(&log_dir).unwrap_or_else(|e| {
            eprintln!(
                "[Logging] Failed to create log directory {:?}: {}",
                log_dir, e
            );
        });
    }

    log_writer::set_log_dir(log_dir.clone());

    match log_writer::prune_old_logs(&log_dir) {
        Ok(count) if count > 0 => {
            eprintln!("[Logging] Pruned {count} expired log file(s)");
        }
        Err(e) => {
            eprintln!("[Logging] Log retention prune failed: {e}");
        }
        _ => {}
    }

    let file_appender = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("app")
        .filename_suffix("log")
        .build(&log_dir)
        .unwrap_or_else(|e| panic!("failed to initialize rolling file appender: {e}"));
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);
    log_writer::set_file_writer(non_blocking);

    let env_filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,tao=warn"));
    let (filter_layer, reload_handle) = reload::Layer::new(env_filter);
    log_state::set_reload_handle(reload_handle);

    let file_layer = fmt::layer()
        .with_writer(|| FileWriterBridge)
        .event_format(UnifiedFileFormat)
        .with_ansi(false);

    let console_layer = fmt::layer()
        .with_writer(std::io::stderr)
        .with_ansi(true)
        .with_target(true)
        .with_level(true)
        .with_file(true)
        .with_line_number(true)
        .compact();

    Registry::default()
        .with(filter_layer)
        .with(file_layer)
        .with(console_layer)
        .init();

    install_panic_hook();

    tracing::info!(target: "Logging", "Log system initialized at {:?}", log_dir);

    guard
}

struct FileWriterBridge;

impl std::io::Write for FileWriterBridge {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if let Some(writer_arc) = log_writer::file_writer_bridge() {
            if let Ok(mut guard) = writer_arc.lock() {
                if let Some(ref mut w) = *guard {
                    return w.write(buf);
                }
            }
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        if let Some(writer_arc) = log_writer::file_writer_bridge() {
            if let Ok(mut guard) = writer_arc.lock() {
                if let Some(ref mut w) = *guard {
                    return w.flush();
                }
            }
        }
        Ok(())
    }
}
