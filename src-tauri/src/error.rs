use serde::Serialize;

#[derive(thiserror::Error, Debug, Serialize)]
#[serde(tag = "kind", content = "detail")]
#[allow(dead_code)]
pub enum AppError {
    #[error("io: {message}")]
    Io {
        message: String,
        io_kind: String,
    },

    #[error("conflict: file has been modified externally")]
    Conflict,

    #[error("parse: {0}")]
    Parse(String),

    #[error("export: {0}")]
    Export(String),

    #[error("search: {0}")]
    Search(String),

    /// Reserved for future cache-layer errors.
    #[allow(dead_code)]
    #[error("cache: {0}")]
    Cache(String),

    #[error("snapshot: {0}")]
    Snapshot(String),

    #[error("chat-history: {0}")]
    ChatHistory(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("permission denied: {0}")]
    PermissionDenied(String),

    #[error("agent: {0}")]
    Agent(String),

    /// Internal runtime error (e.g., spawn_blocking join failure).
    #[error("internal: {0}")]
    Internal(String),
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn io(message: impl Into<String>) -> Self {
        Self::Io {
            message: message.into(),
            io_kind: "Other".to_string(),
        }
    }

    pub fn io_with_kind(kind: std::io::ErrorKind, message: impl Into<String>) -> Self {
        Self::Io {
            message: message.into(),
            io_kind: format!("{:?}", kind),
        }
    }
}

// ── From impls ──────────────────────────────────────────────────────
//
// These convert external errors to AppError by capturing the error
// message as a String. We intentionally lose the std::error::Error
// source chain because Tauri's Serialize bound cannot be satisfied
// by `&dyn Error`. The trade-off is: human-readable error messages at
// the cost of programmatic cause inspection.
//
// For rusqlite errors specifically, we do NOT provide a blanket
// From<rusqlite::Error>. Each module (cache, index, snapshots) maps
// its own rusqlite errors to the semantically correct AppError
// variant (e.g. AppError::Cache, AppError::Search) via local helpers,
// preserving per-operation context in the error message.

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::io_with_kind(e.kind(), e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::Parse(e.to_string())
    }
}

impl From<notify::Error> for AppError {
    fn from(e: notify::Error) -> Self {
        AppError::io(e.to_string())
    }
}
