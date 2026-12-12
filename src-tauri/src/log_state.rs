//! Runtime log filter reload handle and frontend session correlation.

use std::sync::{Mutex, OnceLock};

use tracing_subscriber::reload;
use tracing_subscriber::EnvFilter;

static RELOAD_HANDLE: OnceLock<reload::Handle<EnvFilter, tracing_subscriber::Registry>> =
    OnceLock::new();

static FRONTEND_SESSION_ID: OnceLock<Mutex<Option<String>>> = OnceLock::new();

fn session_store() -> &'static Mutex<Option<String>> {
    FRONTEND_SESSION_ID.get_or_init(|| Mutex::new(None))
}

pub fn set_reload_handle(handle: reload::Handle<EnvFilter, tracing_subscriber::Registry>) {
    let _ = RELOAD_HANDLE.set(handle);
}

pub fn set_frontend_session_id(session_id: String) {
    if let Ok(mut guard) = session_store().lock() {
        *guard = Some(session_id);
    }
}

pub fn get_frontend_session_id() -> Option<String> {
    session_store()
        .lock()
        .ok()
        .and_then(|g| g.clone())
}

pub fn reload_filter(level: &str) -> Result<(), String> {
    let handle = RELOAD_HANDLE
        .get()
        .ok_or_else(|| "Log filter not initialized".to_string())?;
    handle
        .modify(|filter| {
            *filter = EnvFilter::new(format!("{level},tao=warn"));
        })
        .map_err(|e| e.to_string())
}
