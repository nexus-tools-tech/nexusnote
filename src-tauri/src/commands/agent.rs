use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};

use crate::core::agent::{
    execute_tool, revert_session, AgentToolRequest, AgentToolResponse,
};
use crate::core::patch::compute_unified_diff;
use crate::core::sandbox::{resolve_path, WorkspaceRoot};
use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewPatchRequest {
    pub path: String,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewPatchResponse {
    pub diff: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevertResult {
    pub reverted_files: usize,
    pub paths: Vec<String>,
}

fn safe_path_for_log(path: &str) -> String {
    for key in ["USERPROFILE", "HOME"] {
        if let Ok(home) = std::env::var(key) {
            if !home.is_empty() && path.len() >= home.len() && path.starts_with(&home) {
                let rest = path[home.len()..].replace('\\', "/");
                return format!("~{}", rest);
            }
        }
    }
    path.replace('\\', "/")
}

#[tauri::command]
pub fn agent_set_workspace_root(
    workspace: State<'_, WorkspaceRoot>,
    root: Option<String>,
) -> AppResult<()> {
    let path = root
        .as_deref()
        .map(safe_path_for_log)
        .unwrap_or_else(|| "(none)".to_string());
    tracing::info!(target: "agent", path = %path, "agent_set_workspace_root");
    workspace.set(root);
    Ok(())
}

#[tauri::command]
pub fn agent_get_workspace_root(workspace: State<'_, WorkspaceRoot>) -> Option<String> {
    workspace.get()
}

#[tauri::command]
pub async fn agent_tool_execute(
    app: AppHandle,
    workspace: State<'_, WorkspaceRoot>,
    request: AgentToolRequest,
) -> Result<AgentToolResponse, String> {
    let tool = request.tool.clone();
    let session_id = request.session_id.clone();
    tracing::info!(
        target: "agent",
        "agent_tool_execute: tool={} session_id={:?}",
        tool,
        session_id
    );
    let root = workspace.get();
    let response = tauri::async_runtime::spawn_blocking(move || execute_tool(root, &request))
        .await
        .unwrap_or_else(|e| {
            tracing::error!(target: "agent", "agent_tool_execute spawn failed: tool={tool} err={e}");
            AgentToolResponse {
                ok: false,
                result: Value::Null,
                error: Some(format!("spawn failed: {e}")),
                truncated: false,
            }
        });

    if !response.ok {
        tracing::warn!(
            target: "agent",
            "agent_tool_execute failed: tool={} error={:?}",
            tool,
            response.error
        );
    }

    if response.ok
        && matches!(
            tool.as_str(),
            "write_file" | "edit_file" | "apply_patch"
        )
    {
        emit_file_changed(&app, workspace.get(), &response);
    }

    Ok(response)
}

#[tauri::command]
pub async fn agent_tool_batch(
    app: AppHandle,
    workspace: State<'_, WorkspaceRoot>,
    requests: Vec<AgentToolRequest>,
) -> Result<Vec<AgentToolResponse>, String> {
    tracing::info!(target: "agent", "agent_tool_batch: count={}", requests.len());
    let root = workspace.get();
    let mut results = Vec::with_capacity(requests.len());
    for request in requests {
        let tool = request.tool.clone();
        let req = request;
        let root_clone = root.clone();
        let response = tauri::async_runtime::spawn_blocking(move || execute_tool(root_clone, &req))
            .await
            .unwrap_or_else(|e| {
                tracing::error!(target: "agent", "agent_tool_batch spawn failed: tool={tool} err={e}");
                AgentToolResponse {
                    ok: false,
                    result: Value::Null,
                    error: Some(format!("spawn failed: {e}")),
                    truncated: false,
                }
            });

        if !response.ok {
            tracing::warn!(
                target: "agent",
                "agent_tool_batch item failed: tool={} error={:?}",
                tool,
                response.error
            );
        }

        if response.ok
            && matches!(tool.as_str(), "write_file" | "edit_file" | "apply_patch")
        {
            emit_file_changed(&app, workspace.get(), &response);
        }
        results.push(response);
    }
    Ok(results)
}

fn resolve_emit_path(workspace_root: Option<String>, path: &str) -> String {
    if let Some(root) = workspace_root {
        if let Ok(resolved) = resolve_path(&root, path) {
            return resolved.to_string_lossy().to_string();
        }
    }
    path.replace('\\', "/")
}

fn emit_file_changed(
    app: &AppHandle,
    workspace_root: Option<String>,
    response: &AgentToolResponse,
) {
    if let Some(path) = response.result.get("path").and_then(|v| v.as_str()) {
        let absolute = resolve_emit_path(workspace_root.clone(), path);
        let _ = app.emit(
            "agent-file-changed",
            serde_json::json!({ "path": absolute, "relativePath": path }),
        );
    } else if let Some(written) = response.result.get("written").and_then(|v| v.as_array()) {
        for item in written {
            if let Some(path) = item.as_str() {
                let absolute = resolve_emit_path(workspace_root.clone(), path);
                let _ = app.emit(
                    "agent-file-changed",
                    serde_json::json!({ "path": absolute, "relativePath": path }),
                );
            }
        }
    }
}

#[tauri::command]
pub fn agent_preview_patch(request: PreviewPatchRequest) -> PreviewPatchResponse {
    PreviewPatchResponse {
        diff: compute_unified_diff(&request.path, &request.before, &request.after),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreFileItem {
    pub path: String,
    pub content: String,
    #[serde(default)]
    pub delete_if_empty: bool,
}

#[tauri::command]
pub async fn agent_restore_files(
    app: AppHandle,
    workspace: State<'_, WorkspaceRoot>,
    files: Vec<RestoreFileItem>,
) -> AppResult<RevertResult> {
    tracing::info!(target: "agent", "agent_restore_files: count={}", files.len());
    let root = workspace
        .get()
        .ok_or_else(|| crate::error::AppError::Agent("workspace root not set".into()))?;
    let mut restored_paths: Vec<String> = Vec::new();

    for item in files {
        let resolved = resolve_path(&root, &item.path).map_err(|e| {
            crate::error::AppError::Agent(format!("restore failed for {}: {e}", item.path))
        })?;

        if item.delete_if_empty && item.content.is_empty() {
            if resolved.exists() {
                if resolved.is_file() {
                    std::fs::remove_file(&resolved).map_err(|e| {
                        crate::error::AppError::Agent(format!(
                            "delete failed for {}: {e}",
                            item.path
                        ))
                    })?;
                }
            }
        } else {
            if let Some(parent) = resolved.parent() {
                if !parent.exists() {
                    let _ = std::fs::create_dir_all(parent);
                }
            }
            crate::core::atomic_write::atomic_write(&resolved, &item.content).map_err(|e| {
                crate::error::AppError::Agent(format!("restore failed for {}: {e}", item.path))
            })?;
        }

        let absolute = resolved.to_string_lossy().to_string();
        restored_paths.push(absolute.clone());
        let _ = app.emit(
            "agent-file-changed",
            serde_json::json!({ "path": absolute, "relativePath": item.path }),
        );
    }

    tracing::info!(
        target: "agent",
        "agent_restore_files completed: restored={}",
        restored_paths.len()
    );
    Ok(RevertResult {
        reverted_files: restored_paths.len(),
        paths: restored_paths,
    })
}

#[tauri::command]
pub fn agent_revert_session(
    app: AppHandle,
    workspace: State<'_, WorkspaceRoot>,
    session_id: String,
) -> AppResult<RevertResult> {
    tracing::info!(target: "agent", "agent_revert_session: session_id={}", session_id);
    let paths = revert_session(&session_id).map_err(|e| {
        tracing::error!(target: "agent", "agent_revert_session failed: session_id={} err={e}", session_id);
        crate::error::AppError::Agent(e)
    })?;
    let root = workspace.get();
    for path in &paths {
        let absolute = if std::path::Path::new(path).is_absolute() {
            path.clone()
        } else {
            resolve_emit_path(root.clone(), path)
        };
        let _ = app.emit(
            "agent-file-changed",
            serde_json::json!({ "path": absolute, "relativePath": path }),
        );
    }
    tracing::info!(
        target: "agent",
        "agent_revert_session completed: session_id={} reverted_files={}",
        session_id,
        paths.len()
    );
    Ok(RevertResult {
        reverted_files: paths.len(),
        paths,
    })
}
