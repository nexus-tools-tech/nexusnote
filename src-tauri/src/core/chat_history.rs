use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::core::util::OptionalExt;
use crate::error::{AppError, AppResult};

fn chat_err(e: rusqlite::Error) -> AppError {
    tracing::warn!(target: "chat-history", "chat history sqlite error: {}", e);
    AppError::ChatHistory(e.to_string())
}

/// Max persisted sessions per workspace (quota).
pub const MAX_SESSIONS_PER_WORKSPACE: usize = 50;
/// Max persisted messages per session (keeps newest).
pub const MAX_MESSAGES_PER_SESSION: usize = 200;
/// Max bytes per single message content (truncated with marker).
pub const MAX_MESSAGE_CONTENT_LEN: usize = 512 * 1024;
/// Max bytes per patch before/after content (full revert needs full text).
pub const MAX_PATCH_FILE_LEN: usize = 256 * 1024;
/// Default global DB budget for P3 pruning.
pub const DEFAULT_MAX_DB_BYTES: i64 = 100 * 1024 * 1024;

const TRUNC_MARKER: &str = "\n\n…[truncated: 内容超长已截断]";

/// Canonical workspace key: `kind:/normalized/lower/path`.
/// Frontend must produce the same form; backend re-normalizes defensively.
pub fn canonicalize_workspace_key(kind: &str, path: &str) -> String {
    let norm = path.replace('\\', "/").trim().to_string();
    let norm = norm.trim_end_matches('/').to_string();
    format!("{}:{}", kind, norm.to_lowercase())
}

fn truncate_content(content: &str) -> String {
    if content.len() <= MAX_MESSAGE_CONTENT_LEN {
        return content.to_string();
    }
    let mut end = MAX_MESSAGE_CONTENT_LEN;
    while !content.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{}", &content[..end], TRUNC_MARKER)
}

fn truncate_file_text(content: &str) -> String {
    if content.len() <= MAX_PATCH_FILE_LEN {
        return content.to_string();
    }
    let mut end = MAX_PATCH_FILE_LEN;
    while !content.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}{}", &content[..end], TRUNC_MARKER)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub doc_context_json: Option<String>,
    #[serde(default)]
    pub tool_steps_json: Option<String>,
    #[serde(default)]
    pub blocks_json: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
    pub created_at: String,
    pub seq: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedChatSession {
    pub id: String,
    pub workspace_key: String,
    pub workspace_kind: String,
    pub workspace_path: String,
    #[serde(default)]
    pub workspace_label: String,
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default)]
    pub model_id: String,
    #[serde(default)]
    pub intent: Option<String>,
    #[serde(default)]
    pub agent_session_id: Option<String>,
    #[serde(default)]
    pub agent_role: Option<String>,
    #[serde(default)]
    pub has_agent_writes: bool,
    #[serde(default)]
    pub message_count: i64,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub last_chat_at: Option<String>,
    #[serde(default)]
    pub messages: Vec<PersistedMessage>,
}

fn default_mode() -> String {
    "ask".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSessionSummary {
    pub id: String,
    pub workspace_key: String,
    pub workspace_kind: String,
    pub workspace_path: String,
    pub workspace_label: String,
    pub title: String,
    pub mode: String,
    pub model_id: String,
    pub message_count: i64,
    pub created_at: String,
    pub updated_at: String,
    pub last_chat_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSearchHit {
    pub session_id: String,
    pub message_id: String,
    pub workspace_key: String,
    pub role: String,
    pub snippet: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceChatStats {
    pub workspace_key: String,
    pub session_count: i64,
    pub message_count: i64,
    pub last_chat_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatPatchRecord {
    pub session_id: String,
    pub user_message_id: String,
    pub path: String,
    pub before_len: i64,
    pub after_len: i64,
    pub before_content: String,
    pub after_content: String,
    pub diff: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceHistoryEntry {
    pub workspace_key: String,
    pub workspace_kind: String,
    pub workspace_path: String,
    pub workspace_label: String,
    pub session_count: i64,
    pub message_count: i64,
    pub last_chat_at: Option<String>,
}

fn derive_title(session: &PersistedChatSession) -> String {
    if !session.title.trim().is_empty() {
        return session.title.trim().chars().take(60).collect();
    }
    for m in &session.messages {
        if m.role == "user" && !m.content.trim().is_empty() {
            let first_line = m.content.trim().lines().next().unwrap_or("").trim();
            let t: String = first_line.chars().take(32).collect();
            if !t.is_empty() {
                return t;
            }
        }
    }
    "New Chat".to_string()
}

/// SQLite-backed per-workspace LLM history store.
///
/// Sessions + messages are written in a single transaction via upsert.
/// Message rich payloads (docContext/toolSteps/blocks) are opaque JSON
/// strings so frontend type evolution does not require DB migration.
pub struct ChatHistoryStore {
    conn: Connection,
}

impl ChatHistoryStore {
    pub fn new(db_path: &Path) -> AppResult<Self> {
        if let Some(parent) = db_path.parent() {
            if !parent.exists() {
                std::fs::create_dir_all(parent).map_err(AppError::from)?;
            }
        }
        let conn = Connection::open(db_path).map_err(chat_err)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA busy_timeout=5000;
             CREATE TABLE IF NOT EXISTS chat_sessions (
                id TEXT PRIMARY KEY,
                workspace_key TEXT NOT NULL,
                workspace_kind TEXT NOT NULL DEFAULT '',
                workspace_path TEXT NOT NULL DEFAULT '',
                workspace_label TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT 'ask',
                model_id TEXT NOT NULL DEFAULT '',
                intent TEXT,
                agent_session_id TEXT,
                agent_role TEXT,
                has_agent_writes INTEGER NOT NULL DEFAULT 0,
                message_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
                last_chat_at TEXT
             );
             CREATE INDEX IF NOT EXISTS idx_chat_sessions_ws ON chat_sessions(workspace_key, updated_at DESC);
             CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated ON chat_sessions(updated_at DESC);
             CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
                workspace_key TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                doc_context_json TEXT,
                tool_steps_json TEXT,
                blocks_json TEXT,
                model_id TEXT,
                created_at TEXT NOT NULL,
                seq INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, seq ASC);
             CREATE INDEX IF NOT EXISTS idx_chat_messages_ws ON chat_messages(workspace_key);
             CREATE TABLE IF NOT EXISTS chat_patches (
                session_id TEXT NOT NULL,
                user_message_id TEXT NOT NULL,
                path TEXT NOT NULL,
                before_len INTEGER NOT NULL DEFAULT 0,
                after_len INTEGER NOT NULL DEFAULT 0,
                before_content TEXT NOT NULL DEFAULT '',
                after_content TEXT NOT NULL DEFAULT '',
                diff TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             );
             CREATE INDEX IF NOT EXISTS idx_chat_patches_session ON chat_patches(session_id);",
        )
        .map_err(chat_err)?;

        // Lightweight migrations for DBs created by earlier P0 builds.
        let _ = conn.execute_batch(
            "ALTER TABLE chat_sessions ADD COLUMN workspace_kind TEXT NOT NULL DEFAULT '';
             ALTER TABLE chat_sessions ADD COLUMN workspace_path TEXT NOT NULL DEFAULT '';
             ALTER TABLE chat_sessions ADD COLUMN workspace_label TEXT NOT NULL DEFAULT '';",
        );
        // Patches first shipped without full before/after (audit-only). Add for revert-after-restart.
        let _ = conn.execute_batch(
            "ALTER TABLE chat_patches ADD COLUMN before_content TEXT NOT NULL DEFAULT '';
             ALTER TABLE chat_patches ADD COLUMN after_content TEXT NOT NULL DEFAULT '';",
        );
        Ok(Self { conn })
    }

    fn canonical_key(session: &PersistedChatSession) -> String {
        if session.workspace_key.contains(':') {
            // Re-normalize path half defensively.
            let mut parts = session.workspace_key.splitn(2, ':');
            let kind = parts.next().unwrap_or("folder");
            let p = parts.next().unwrap_or("");
            canonicalize_workspace_key(kind, p)
        } else {
            canonicalize_workspace_key(&session.workspace_kind, &session.workspace_path)
        }
    }

    /// Insert or replace a full session + its messages atomically.
    pub fn upsert_session(&self, session: &PersistedChatSession) -> AppResult<()> {
        if session.id.trim().is_empty() {
            return Err(AppError::ChatHistory("session id is empty".into()));
        }
        let ws_key = Self::canonical_key(session);
        let title = derive_title(session);
        // Keep newest N messages only.
        let mut msgs = session.messages.clone();
        msgs.sort_by_key(|m| m.seq);
        if msgs.len() > MAX_MESSAGES_PER_SESSION {
            let skip = msgs.len() - MAX_MESSAGES_PER_SESSION;
            msgs = msgs.into_iter().skip(skip).collect();
        }
        // Re-sequence to 0..n for stable restore.
        for (i, m) in msgs.iter_mut().enumerate() {
            m.seq = i as i64;
            m.content = truncate_content(&m.content);
            if m.created_at.trim().is_empty() {
                m.created_at = now_iso();
            }
        }
        let now = now_iso();
        let created_at = if session.created_at.trim().is_empty() {
            now.clone()
        } else {
            session.created_at.clone()
        };
        let last_chat = session.last_chat_at.clone().or_else(|| {
            msgs.last().map(|m| m.created_at.clone())
        });

        let tx = self.conn.unchecked_transaction().map_err(chat_err)?;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO chat_sessions
                     (id, workspace_key, workspace_kind, workspace_path, workspace_label, title, mode, model_id, intent, agent_session_id, agent_role, has_agent_writes, message_count, created_at, updated_at, last_chat_at)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
                     ON CONFLICT(id) DO UPDATE SET
                       workspace_key=excluded.workspace_key, workspace_kind=excluded.workspace_kind,
                       workspace_path=excluded.workspace_path, workspace_label=excluded.workspace_label,
                       title=excluded.title, mode=excluded.mode, model_id=excluded.model_id,
                       intent=excluded.intent, agent_session_id=excluded.agent_session_id,
                       agent_role=excluded.agent_role, has_agent_writes=excluded.has_agent_writes,
                       message_count=excluded.message_count, updated_at=excluded.updated_at,
                       last_chat_at=excluded.last_chat_at",
                )
                .map_err(chat_err)?;
            stmt.execute(rusqlite::params![
                session.id,
                ws_key,
                session.workspace_kind,
                session.workspace_path,
                session.workspace_label,
                title,
                if session.mode.is_empty() { "ask".to_string() } else { session.mode.clone() },
                session.model_id,
                session.intent,
                session.agent_session_id,
                session.agent_role,
                if session.has_agent_writes { 1 } else { 0 },
                msgs.len() as i64,
                created_at,
                now,
                last_chat,
            ])
            .map_err(chat_err)?;
        }
        {
            let mut del = tx
                .prepare("DELETE FROM chat_messages WHERE session_id = ?1")
                .map_err(chat_err)?;
            del.execute(rusqlite::params![session.id]).map_err(chat_err)?;
            let mut ins = tx
                .prepare(
                    "INSERT INTO chat_messages
                     (id, session_id, workspace_key, role, content, doc_context_json, tool_steps_json, blocks_json, model_id, created_at, seq)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                )
                .map_err(chat_err)?;
            for m in &msgs {
                ins.execute(rusqlite::params![
                    m.id,
                    session.id,
                    ws_key,
                    m.role,
                    m.content,
                    m.doc_context_json,
                    m.tool_steps_json,
                    m.blocks_json,
                    m.model_id,
                    m.created_at,
                    m.seq,
                ])
                .map_err(chat_err)?;
            }
        }
        tx.commit().map_err(chat_err)?;
        // Enforce per-workspace session quota (keep newest).
        let _ = self.prune_sessions(&ws_key, MAX_SESSIONS_PER_WORKSPACE);
        Ok(())
    }

    pub fn list_sessions(
        &self,
        workspace_key: &str,
        limit: usize,
        offset: usize,
    ) -> AppResult<Vec<ChatSessionSummary>> {
        let ws = normalize_key_arg(workspace_key);
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, workspace_key, workspace_kind, workspace_path, workspace_label, title, mode, model_id, message_count, created_at, updated_at, last_chat_at
                 FROM chat_sessions WHERE workspace_key = ?1
                 ORDER BY COALESCE(last_chat_at, updated_at) DESC
                 LIMIT ?2 OFFSET ?3",
            )
            .map_err(chat_err)?;
        let rows = stmt
            .query_map(
                rusqlite::params![ws, limit as i64, offset as i64],
                |row| {
                    Ok(ChatSessionSummary {
                        id: row.get(0)?,
                        workspace_key: row.get(1)?,
                        workspace_kind: row.get(2)?,
                        workspace_path: row.get(3)?,
                        workspace_label: row.get(4)?,
                        title: row.get(5)?,
                        mode: row.get(6)?,
                        model_id: row.get(7)?,
                        message_count: row.get(8)?,
                        created_at: row.get(9)?,
                        updated_at: row.get(10)?,
                        last_chat_at: row.get(11)?,
                    })
                },
            )
            .map_err(chat_err)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(chat_err)?);
        }
        Ok(out)
    }

    pub fn get_session(&self, session_id: &str) -> AppResult<Option<PersistedChatSession>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, workspace_key, workspace_kind, workspace_path, workspace_label, title, mode, model_id, intent, agent_session_id, agent_role, has_agent_writes, message_count, created_at, updated_at, last_chat_at
                 FROM chat_sessions WHERE id = ?1",
            )
            .map_err(chat_err)?;
        let head = stmt
            .query_row(rusqlite::params![session_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, i64>(11)?,
                    row.get::<_, i64>(12)?,
                    row.get::<_, String>(13)?,
                    row.get::<_, String>(14)?,
                    row.get::<_, Option<String>>(15)?,
                ))
            })
            .optional()
            .map_err(chat_err)?;
        let Some(h) = head else { return Ok(None) };
        let mut mstmt = self
            .conn
            .prepare(
                "SELECT id, role, content, doc_context_json, tool_steps_json, blocks_json, model_id, created_at, seq
                 FROM chat_messages WHERE session_id = ?1 ORDER BY seq ASC",
            )
            .map_err(chat_err)?;
        let mrows = mstmt
            .query_map(rusqlite::params![session_id], |row| {
                Ok(PersistedMessage {
                    id: row.get(0)?,
                    role: row.get(1)?,
                    content: row.get(2)?,
                    doc_context_json: row.get(3)?,
                    tool_steps_json: row.get(4)?,
                    blocks_json: row.get(5)?,
                    model_id: row.get(6)?,
                    created_at: row.get(7)?,
                    seq: row.get(8)?,
                })
            })
            .map_err(chat_err)?;
        let mut messages = Vec::new();
        for r in mrows {
            messages.push(r.map_err(chat_err)?);
        }
        Ok(Some(PersistedChatSession {
            id: h.0,
            workspace_key: h.1,
            workspace_kind: h.2,
            workspace_path: h.3,
            workspace_label: h.4,
            title: h.5,
            mode: h.6,
            model_id: h.7,
            intent: h.8,
            agent_session_id: h.9,
            agent_role: h.10,
            has_agent_writes: h.11 != 0,
            message_count: h.12,
            created_at: h.13,
            updated_at: h.14,
            last_chat_at: h.15,
            messages,
        }))
    }

    pub fn delete_session(&self, session_id: &str) -> AppResult<bool> {
        let tx = self.conn.unchecked_transaction().map_err(chat_err)?;
        tx.execute(
            "DELETE FROM chat_messages WHERE session_id = ?1",
            rusqlite::params![session_id],
        )
        .map_err(chat_err)?;
        tx.execute(
            "DELETE FROM chat_patches WHERE session_id = ?1",
            rusqlite::params![session_id],
        )
        .map_err(chat_err)?;
        let n = tx
            .execute(
                "DELETE FROM chat_sessions WHERE id = ?1",
                rusqlite::params![session_id],
            )
            .map_err(chat_err)?;
        tx.commit().map_err(chat_err)?;
        Ok(n > 0)
    }

    pub fn rename_session(&self, session_id: &str, title: &str) -> AppResult<()> {
        let t: String = title.trim().chars().take(60).collect();
        if t.is_empty() {
            return Err(AppError::ChatHistory("title is empty".into()));
        }
        self.conn
            .execute(
                "UPDATE chat_sessions SET title = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2",
                rusqlite::params![t, session_id],
            )
            .map_err(chat_err)?;
        Ok(())
    }

    pub fn clear_workspace(&self, workspace_key: &str) -> AppResult<usize> {
        let ws = normalize_key_arg(workspace_key);
        let tx = self.conn.unchecked_transaction().map_err(chat_err)?;
        tx.execute(
            "DELETE FROM chat_messages WHERE workspace_key = ?1",
            rusqlite::params![ws],
        )
        .map_err(chat_err)?;
        // Delete patches whose session belongs to this workspace.
        tx.execute(
            "DELETE FROM chat_patches WHERE session_id IN (SELECT id FROM chat_sessions WHERE workspace_key = ?1)",
            rusqlite::params![ws],
        )
        .map_err(chat_err)?;
        let n = tx
            .execute(
                "DELETE FROM chat_sessions WHERE workspace_key = ?1",
                rusqlite::params![ws],
            )
            .map_err(chat_err)?;
        tx.commit().map_err(chat_err)?;
        Ok(n as usize)
    }

    pub fn record_patch(
        &self,
        session_id: &str,
        user_message_id: &str,
        path: &str,
        before_len: i64,
        after_len: i64,
        before_content: &str,
        after_content: &str,
        diff: &str,
    ) -> AppResult<()> {
        let d: String = diff.chars().take(20000).collect();
        let before = truncate_file_text(before_content);
        let after = truncate_file_text(after_content);
        // De-dupe: same session+message+path keeps latest (re-run of same turn).
        self.conn
            .execute(
                "DELETE FROM chat_patches WHERE session_id = ?1 AND user_message_id = ?2 AND path = ?3",
                rusqlite::params![session_id, user_message_id, path],
            )
            .map_err(chat_err)?;
        self.conn
            .execute(
                "INSERT INTO chat_patches (session_id, user_message_id, path, before_len, after_len, before_content, after_content, diff) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                rusqlite::params![session_id, user_message_id, path, before_len, after_len, before, after, d],
            )
            .map_err(chat_err)?;
        Ok(())
    }

    /// Full patch records for a session (ordered oldest-first) — used to
    /// rebuild revert state after restart.
    pub fn list_patches(&self, session_id: &str) -> AppResult<Vec<ChatPatchRecord>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT session_id, user_message_id, path, before_len, after_len, before_content, after_content, diff, created_at
                 FROM chat_patches WHERE session_id = ?1 ORDER BY created_at ASC",
            )
            .map_err(chat_err)?;
        let rows = stmt
            .query_map(rusqlite::params![session_id], |row| {
                Ok(ChatPatchRecord {
                    session_id: row.get(0)?,
                    user_message_id: row.get(1)?,
                    path: row.get(2)?,
                    before_len: row.get(3)?,
                    after_len: row.get(4)?,
                    before_content: row.get(5)?,
                    after_content: row.get(6)?,
                    diff: row.get(7)?,
                    created_at: row.get(8)?,
                })
            })
            .map_err(chat_err)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(chat_err)?);
        }
        Ok(out)
    }

    /// All workspaces that have any history (for the history-workspace browser).
    pub fn list_workspaces(&self) -> AppResult<Vec<WorkspaceHistoryEntry>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT workspace_key, MAX(workspace_kind), MAX(workspace_path), MAX(workspace_label),
                        COUNT(*), COALESCE(SUM(message_count),0), MAX(COALESCE(last_chat_at, updated_at))
                 FROM chat_sessions GROUP BY workspace_key
                 ORDER BY MAX(COALESCE(last_chat_at, updated_at)) DESC",
            )
            .map_err(chat_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(WorkspaceHistoryEntry {
                    workspace_key: row.get(0)?,
                    workspace_kind: row.get(1)?,
                    workspace_path: row.get(2)?,
                    workspace_label: row.get(3)?,
                    session_count: row.get(4)?,
                    message_count: row.get(5)?,
                    last_chat_at: row.get(6)?,
                })
            })
            .map_err(chat_err)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(chat_err)?);
        }
        Ok(out)
    }

    pub fn search(
        &self,
        workspace_key: Option<&str>,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<ChatSearchHit>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let like = format!("%{}%", q);
        let lim = (limit.clamp(1, 100)) as i64;
        let mut out = Vec::new();
        if let Some(ws) = workspace_key {
            let wsn = normalize_key_arg(ws);
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT session_id, id, workspace_key, role, substr(content,1,240), created_at
                     FROM chat_messages WHERE workspace_key = ?1 AND content LIKE ?2 ESCAPE '\\'
                     ORDER BY created_at DESC LIMIT ?3",
                )
                .map_err(chat_err)?;
            let rows = stmt
                .query_map(rusqlite::params![wsn, like, lim], |row| {
                    Ok(ChatSearchHit {
                        session_id: row.get(0)?,
                        message_id: row.get(1)?,
                        workspace_key: row.get(2)?,
                        role: row.get(3)?,
                        snippet: row.get(4)?,
                        created_at: row.get(5)?,
                    })
                })
                .map_err(chat_err)?;
            for r in rows {
                out.push(r.map_err(chat_err)?);
            }
        } else {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT session_id, id, workspace_key, role, substr(content,1,240), created_at
                     FROM chat_messages WHERE content LIKE ?1 ESCAPE '\\'
                     ORDER BY created_at DESC LIMIT ?2",
                )
                .map_err(chat_err)?;
            let rows = stmt
                .query_map(rusqlite::params![like, lim], |row| {
                    Ok(ChatSearchHit {
                        session_id: row.get(0)?,
                        message_id: row.get(1)?,
                        workspace_key: row.get(2)?,
                        role: row.get(3)?,
                        snippet: row.get(4)?,
                        created_at: row.get(5)?,
                    })
                })
                .map_err(chat_err)?;
            for r in rows {
                out.push(r.map_err(chat_err)?);
            }
        }
        Ok(out)
    }

    pub fn workspace_stats(&self, workspace_key: &str) -> AppResult<WorkspaceChatStats> {
        let ws = normalize_key_arg(workspace_key);
        let (sc, mc, last): (i64, i64, Option<String>) = self
            .conn
            .query_row(
                "SELECT COUNT(*), COALESCE(SUM(message_count),0), MAX(COALESCE(last_chat_at, updated_at))
                 FROM chat_sessions WHERE workspace_key = ?1",
                rusqlite::params![ws],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(chat_err)?;
        Ok(WorkspaceChatStats {
            workspace_key: ws,
            session_count: sc,
            message_count: mc,
            last_chat_at: last,
        })
    }

    /// Keep newest `keep` sessions for a workspace. Returns removed count.
    pub fn prune_sessions(&self, workspace_key: &str, keep: usize) -> AppResult<usize> {
        let ws = normalize_key_arg(workspace_key);
        let ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id FROM chat_sessions WHERE workspace_key = ?1
                     ORDER BY COALESCE(last_chat_at, updated_at) DESC LIMIT -1 OFFSET ?2",
                )
                .map_err(chat_err)?;
            let rows = stmt
                .query_map(rusqlite::params![ws, keep as i64], |row| row.get(0))
                .map_err(chat_err)?;
            let mut v = Vec::new();
            for r in rows {
                v.push(r.map_err(chat_err)?);
            }
            v
        };
        let mut removed = 0;
        for id in ids {
            if self.delete_session(&id)? {
                removed += 1;
            }
        }
        Ok(removed)
    }

    /// Estimate DB content bytes (messages + patches) for quota UI.
    pub fn estimate_size(&self) -> AppResult<i64> {
        let n: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(LENGTH(content)),0) + COALESCE(SUM(LENGTH(COALESCE(tool_steps_json,''))),0) + COALESCE(SUM(LENGTH(COALESCE(blocks_json,''))),0) FROM chat_messages",
                [],
                |row| row.get(0),
            )
            .map_err(chat_err)?;
        let p: i64 = self
            .conn
            .query_row("SELECT COALESCE(SUM(LENGTH(diff)),0) + COALESCE(SUM(LENGTH(COALESCE(before_content,''))),0) + COALESCE(SUM(LENGTH(COALESCE(after_content,''))),0) FROM chat_patches", [], |row| {
                row.get(0)
            })
            .map_err(chat_err)?;
        Ok(n + p)
    }

    /// Global prune to fit byte budget: delete oldest sessions first.
    /// Returns removed session count.
    pub fn prune_to_size(&self, max_bytes: i64) -> AppResult<usize> {
        if self.estimate_size()? <= max_bytes {
            return Ok(0);
        }
        let ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id FROM chat_sessions ORDER BY COALESCE(last_chat_at, updated_at) ASC",
                )
                .map_err(chat_err)?;
            let rows = stmt
                .query_map([], |row| row.get(0))
                .map_err(chat_err)?;
            let mut v = Vec::new();
            for r in rows {
                v.push(r.map_err(chat_err)?);
            }
            v
        };
        let mut removed = 0;
        for id in ids {
            if self.estimate_size()? <= max_bytes {
                break;
            }
            if self.delete_session(&id)? {
                removed += 1;
            }
        }
        Ok(removed)
    }

    /// Global counts for diagnostics (no content/titles — desensitized by design).
    pub fn diagnostics_summary(&self) -> (i64, i64, i64) {
        let sessions: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM chat_sessions", [], |row| row.get(0))
            .unwrap_or(0);
        let messages: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
            .unwrap_or(0);
        let bytes = self.estimate_size().unwrap_or(0);
        (sessions, messages, bytes)
    }

    pub fn export_markdown(&self, session_id: &str) -> AppResult<String> {
        let Some(s) = self.get_session(session_id)? else {
            return Err(AppError::ChatHistory("session not found".into()));
        };
        let mut out = String::new();
        out.push_str(&format!("# {}\n\n", s.title));
        out.push_str(&format!(
            "- Workspace: {} ({})\n- Mode: {} / Model: {}\n- Time: {}\n\n---\n\n",
            s.workspace_label,
            s.workspace_path,
            s.mode,
            s.model_id,
            s.created_at,
        ));
        for m in &s.messages {
            let who = if m.role == "user" { "User" } else { "Assistant" };
            out.push_str(&format!("## {}\n\n{}\n\n", who, m.content));
        }
        Ok(out)
    }
}

fn normalize_key_arg(key: &str) -> String {
    let k = key.trim();
    if let Some(idx) = k.find(':') {
        let (kind, p) = k.split_at(idx);
        let p = &p[1..];
        canonicalize_workspace_key(kind, p)
    } else {
        k.to_lowercase()
    }
}

fn now_iso() -> String {
    chrono_iso_now()
}

fn chrono_iso_now() -> String {
    // No chrono dep: use simple format from system time via rusqlite strftime-compatible string.
    // Fallback to seconds precision; sufficient for ordering (seq is authoritative).
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Format as sortable pseudo-ISO; loader treats as opaque string.
    format!("ts-{secs}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem_store() -> ChatHistoryStore {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE chat_sessions (id TEXT PRIMARY KEY, workspace_key TEXT NOT NULL, workspace_kind TEXT NOT NULL DEFAULT '', workspace_path TEXT NOT NULL DEFAULT '', workspace_label TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'ask', model_id TEXT NOT NULL DEFAULT '', intent TEXT, agent_session_id TEXT, agent_role TEXT, has_agent_writes INTEGER NOT NULL DEFAULT 0, message_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', last_chat_at TEXT);
             CREATE TABLE chat_messages (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, workspace_key TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, doc_context_json TEXT, tool_steps_json TEXT, blocks_json TEXT, model_id TEXT, created_at TEXT NOT NULL, seq INTEGER NOT NULL);
             CREATE TABLE chat_patches (session_id TEXT NOT NULL, user_message_id TEXT NOT NULL, path TEXT NOT NULL, before_len INTEGER NOT NULL DEFAULT 0, after_len INTEGER NOT NULL DEFAULT 0, before_content TEXT NOT NULL DEFAULT '', after_content TEXT NOT NULL DEFAULT '', diff TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '');",
        )
        .unwrap();
        ChatHistoryStore { conn }
    }

    fn sample_session(id: &str, ws: &str) -> PersistedChatSession {
        PersistedChatSession {
            id: id.to_string(),
            workspace_key: ws.to_string(),
            workspace_kind: "folder".to_string(),
            workspace_path: "D:\\proj".to_string(),
            workspace_label: "proj".to_string(),
            title: "".to_string(),
            mode: "agent".to_string(),
            model_id: "m1".to_string(),
            intent: None,
            agent_session_id: Some("agent-1".to_string()),
            agent_role: None,
            has_agent_writes: true,
            message_count: 2,
            created_at: "ts-1".to_string(),
            updated_at: "ts-1".to_string(),
            last_chat_at: Some("ts-2".to_string()),
            messages: vec![
                PersistedMessage {
                    id: format!("{id}-u1"),
                    role: "user".to_string(),
                    content: "帮我改这个文件".to_string(),
                    doc_context_json: None,
                    tool_steps_json: None,
                    blocks_json: None,
                    model_id: None,
                    created_at: "ts-1".to_string(),
                    seq: 0,
                },
                PersistedMessage {
                    id: format!("{id}-a1"),
                    role: "assistant".to_string(),
                    content: "已修改".to_string(),
                    doc_context_json: None,
                    tool_steps_json: Some("[{\"id\":\"t1\"}]".to_string()),
                    blocks_json: None,
                    model_id: Some("m1".to_string()),
                    created_at: "ts-2".to_string(),
                    seq: 1,
                },
            ],
        }
    }

    #[test]
    fn upsert_list_get_roundtrip() {
        let s = mem_store();
        let ws = canonicalize_workspace_key("folder", "D:\\Proj");
        s.upsert_session(&sample_session("s1", &ws)).unwrap();
        let list = s.list_sessions(&ws, 10, 0).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "帮我改这个文件");
        let got = s.get_session("s1").unwrap().unwrap();
        assert_eq!(got.messages.len(), 2);
        assert_eq!(got.messages[1].tool_steps_json.as_deref(), Some("[{\"id\":\"t1\"}]"));
    }

    #[test]
    fn canonical_key_is_case_insensitive() {
        assert_eq!(
            canonicalize_workspace_key("folder", "D:\\Proj\\A"),
            canonicalize_workspace_key("folder", "d:/proj/a")
        );
    }

    #[test]
    fn prune_keeps_newest() {
        let s = mem_store();
        let ws = canonicalize_workspace_key("folder", "D:\\p");
        for i in 0..5 {
            let mut sess = sample_session(&format!("s{i}"), &ws);
            sess.last_chat_at = Some(format!("ts-{i}"));
            sess.created_at = format!("ts-{i}");
            s.upsert_session(&sess).unwrap();
        }
        let pruned = s.prune_sessions(&ws, 2).unwrap();
        assert_eq!(pruned, 3);
        assert_eq!(s.list_sessions(&ws, 10, 0).unwrap().len(), 2);
    }

    #[test]
    fn search_and_export() {
        let s = mem_store();
        let ws = canonicalize_workspace_key("folder", "D:\\p");
        s.upsert_session(&sample_session("s9", &ws)).unwrap();
        let hits = s.search(Some(&ws), "改这个", 10).unwrap();
        assert_eq!(hits.len(), 1);
        let md = s.export_markdown("s9").unwrap();
        assert!(md.contains("帮我改这个文件"));
    }

    #[test]
    fn patch_full_content_roundtrip_and_workspaces() {
        let s = mem_store();
        let ws = canonicalize_workspace_key("folder", "D:\\p");
        s.upsert_session(&sample_session("sp1", &ws)).unwrap();
        s.record_patch("sp1", "u1", "a.md", 3, 5, "old", "newer", "diff-here")
            .unwrap();
        let patches = s.list_patches("sp1").unwrap();
        assert_eq!(patches.len(), 1);
        assert_eq!(patches[0].before_content, "old");
        assert_eq!(patches[0].after_content, "newer");
        let wss = s.list_workspaces().unwrap();
        assert_eq!(wss.len(), 1);
        assert_eq!(wss[0].session_count, 1);
    }
}
