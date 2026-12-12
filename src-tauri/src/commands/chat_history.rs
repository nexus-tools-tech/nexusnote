use std::path::Path;
use std::sync::Mutex;

use crate::core::chat_history::{
    canonicalize_workspace_key, ChatHistoryStore, ChatPatchRecord, ChatSearchHit,
    ChatSessionSummary, PersistedChatSession, WorkspaceChatStats, WorkspaceHistoryEntry,
    DEFAULT_MAX_DB_BYTES,
};
use crate::error::{AppError, AppResult};

static CHAT_HISTORY_STORE: std::sync::LazyLock<Mutex<Option<ChatHistoryStore>>> =
    std::sync::LazyLock::new(|| Mutex::new(None));

pub fn init_chat_history_store(app_data_dir: &Path) -> AppResult<()> {
    let db_path = app_data_dir.join("chat-history.db");
    let store = ChatHistoryStore::new(&db_path)?;
    let mut global = CHAT_HISTORY_STORE.lock().map_err(|e| {
        AppError::ChatHistory(format!("chat history lock poisoned: {e}"))
    })?;
    *global = Some(store);
    tracing::info!(target: "chat-history", "chat history store ready");
    Ok(())
}

fn with_store<T>(f: impl FnOnce(&ChatHistoryStore) -> AppResult<T>) -> AppResult<T> {
    let global = CHAT_HISTORY_STORE
        .lock()
        .map_err(|e| AppError::ChatHistory(format!("chat history lock poisoned: {e}")))?;
    match global.as_ref() {
        Some(store) => f(store),
        None => Err(AppError::ChatHistory("chat history store not initialized".into())),
    }
}

#[tauri::command]
pub fn chat_list_sessions(
    workspace_key: String,
    limit: Option<usize>,
    offset: Option<usize>,
) -> AppResult<Vec<ChatSessionSummary>> {
    let limit = limit.unwrap_or(50).clamp(1, 200);
    let offset = offset.unwrap_or(0);
    with_store(|s| s.list_sessions(&workspace_key, limit, offset))
}

#[tauri::command]
pub fn chat_get_session(session_id: String) -> AppResult<Option<PersistedChatSession>> {
    with_store(|s| s.get_session(&session_id))
}

#[tauri::command]
pub fn chat_upsert_session(session: PersistedChatSession) -> AppResult<()> {
    tracing::debug!(
        target: "chat-history",
        "chat_upsert_session: id={} ws={} msgs={}",
        session.id,
        session.workspace_key,
        session.messages.len()
    );
    with_store(|s| s.upsert_session(&session))
}

#[tauri::command]
pub fn chat_delete_session(session_id: String) -> AppResult<bool> {
    with_store(|s| s.delete_session(&session_id))
}

#[tauri::command]
pub fn chat_rename_session(session_id: String, title: String) -> AppResult<()> {
    with_store(|s| s.rename_session(&session_id, &title))
}

#[tauri::command]
pub fn chat_clear_workspace(workspace_key: String) -> AppResult<usize> {
    tracing::info!(target: "chat-history", "chat_clear_workspace: ws={}", workspace_key);
    with_store(|s| s.clear_workspace(&workspace_key))
}

#[tauri::command]
pub fn chat_search(
    workspace_key: Option<String>,
    query: String,
    limit: Option<usize>,
) -> AppResult<Vec<ChatSearchHit>> {
    with_store(|s| {
        s.search(
            workspace_key.as_deref(),
            &query,
            limit.unwrap_or(20),
        )
    })
}

#[tauri::command]
pub fn chat_workspace_stats(workspace_key: String) -> AppResult<WorkspaceChatStats> {
    with_store(|s| s.workspace_stats(&workspace_key))
}

#[tauri::command]
pub fn chat_record_patch(
    session_id: String,
    user_message_id: String,
    path: String,
    before_len: i64,
    after_len: i64,
    diff: String,
    before_content: Option<String>,
    after_content: Option<String>,
) -> AppResult<()> {
    with_store(|s| {
        s.record_patch(
            &session_id,
            &user_message_id,
            &path,
            before_len,
            after_len,
            before_content.as_deref().unwrap_or(""),
            after_content.as_deref().unwrap_or(""),
            &diff,
        )
    })
}

#[tauri::command]
pub fn chat_list_patches(session_id: String) -> AppResult<Vec<ChatPatchRecord>> {
    with_store(|s| s.list_patches(&session_id))
}

#[tauri::command]
pub fn chat_list_workspaces() -> AppResult<Vec<WorkspaceHistoryEntry>> {
    with_store(|s| s.list_workspaces())
}

#[tauri::command]
pub fn chat_canonical_key(kind: String, path: String) -> String {
    canonicalize_workspace_key(&kind, &path)
}

/// Best-effort startup quota enforcement (never fails startup).
pub fn startup_prune_best_effort() {
    let _ = with_store(|s| {
        let removed = s.prune_to_size(DEFAULT_MAX_DB_BYTES)?;
        if removed > 0 {
            tracing::info!(target: "chat-history", "startup prune removed={}", removed);
        }
        Ok(())
    });
}

/// Desensitized counts for diagnostics bundles (no titles/content).
pub fn diagnostics_summary_json() -> serde_json::Value {
    with_store(|s| {
        let (sessions, messages, bytes) = s.diagnostics_summary();
        Ok(serde_json::json!({
            "sessions": sessions,
            "messages": messages,
            "bytes": bytes,
        }))
    })
    .unwrap_or(serde_json::Value::Null)
}

#[tauri::command]
pub fn chat_export_markdown(session_id: String) -> AppResult<String> {
    with_store(|s| s.export_markdown(&session_id))
}

#[tauri::command]
pub fn chat_estimate_size() -> AppResult<i64> {
    with_store(|s| s.estimate_size())
}

/// Quota enforcement: per-workspace keep + global byte budget.
/// Returns total removed sessions.
#[tauri::command]
pub fn chat_prune(
    workspace_key: Option<String>,
    keep_per_workspace: Option<usize>,
    max_bytes: Option<i64>,
) -> AppResult<usize> {
    let keep = keep_per_workspace.unwrap_or(50).clamp(1, 200);
    let budget = max_bytes.unwrap_or(DEFAULT_MAX_DB_BYTES);
    with_store(|s| {
        let mut removed = 0;
        if let Some(ws) = workspace_key.as_deref() {
            removed += s.prune_sessions(ws, keep)?;
        }
        removed += s.prune_to_size(budget)?;
        if removed > 0 {
            tracing::info!(target: "chat-history", "chat_prune removed={}", removed);
        }
        Ok(removed)
    })
}
