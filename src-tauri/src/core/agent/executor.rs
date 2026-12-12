use std::collections::HashMap;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use glob::Pattern;
use regex::Regex;
use serde_json::{json, Value};
use walkdir::WalkDir;

use crate::core::agent::session_store::record_snapshot;
use crate::core::agent::types::{AgentToolRequest, AgentToolResponse, MAX_OUTPUT_CHARS, MAX_OUTPUT_LINES};
use crate::core::atomic_write;
use crate::core::documents::extensions::{extension_from_path, is_supported_extension};
use crate::core::patch::{apply_line_range, apply_search_replace, apply_unified_diff, compute_unified_diff};
use crate::core::sandbox::{check_read_policy, check_write_policy, resolve_path, resolve_read_path, resolve_write_path};
use crate::error::{AppError, AppResult};

static WRITE_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();

fn write_guard() -> std::sync::MutexGuard<'static, ()> {
    WRITE_MUTEX
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap()
}

fn truncate_output(text: &str) -> (String, bool) {
    let lines: Vec<&str> = text.lines().collect();
    let line_truncated = lines.len() > MAX_OUTPUT_LINES;
    let mut out = if line_truncated {
        lines[..MAX_OUTPUT_LINES].join("\n")
    } else {
        text.to_string()
    };
    let char_truncated = out.len() > MAX_OUTPUT_CHARS;
    if char_truncated {
        out.truncate(MAX_OUTPUT_CHARS);
        out.push_str("\n...[truncated]");
    }
    (out, line_truncated || char_truncated)
}

fn ok_result(value: Value, truncated: bool) -> AgentToolResponse {
    AgentToolResponse {
        ok: true,
        result: value,
        error: None,
        truncated,
    }
}

fn err_result(msg: impl Into<String>) -> AgentToolResponse {
    let message = msg.into();
    tracing::warn!(target: "agent", "tool error: {}", message);
    AgentToolResponse {
        ok: false,
        result: Value::Null,
        error: Some(message),
        truncated: false,
    }
}

pub fn execute_tool(
    workspace_root: Option<String>,
    request: &AgentToolRequest,
) -> AgentToolResponse {
    tracing::info!(
        target: "agent",
        "execute_tool: tool={} session_id={:?}",
        request.tool,
        request.session_id
    );
    let root = match workspace_root {
        Some(r) if !r.trim().is_empty() => r,
        _ => {
            tracing::warn!(target: "agent", "execute_tool: workspace root not set");
            return err_result("workspace root not set");
        }
    };

    match request.tool.as_str() {
        "list_dir" => exec_list_dir(&root, &request.arguments),
        "read_file" => exec_read_file(&root, &request.arguments),
        "write_file" => exec_write_file(&root, &request.arguments, request.session_id.as_deref()),
        "edit_file" => exec_edit_file(&root, &request.arguments, request.session_id.as_deref()),
        "apply_patch" => exec_apply_patch(&root, &request.arguments, request.session_id.as_deref()),
        "glob_files" => exec_glob_files(&root, &request.arguments),
        "grep_content" => exec_grep_content(&root, &request.arguments),
        "search_workspace" => exec_search_workspace(&request.arguments),
        "run_shell" => exec_run_shell(&root, &request.arguments, request.shell_enabled.unwrap_or(false)),
        other => {
            tracing::warn!(target: "agent", "execute_tool: unknown tool={other}");
            err_result(format!("unknown tool: {other}"))
        }
    }
}

fn get_str(args: &Value, key: &str) -> AppResult<String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(String::from)
        .ok_or_else(|| AppError::Agent(format!("missing argument: {key}")))
}

fn get_str_any(args: &Value, keys: &[&str]) -> AppResult<String> {
    for key in keys {
        if let Some(value) = args.get(key).and_then(|v| v.as_str()) {
            return Ok(value.to_string());
        }
    }
    Err(AppError::Agent(format!("missing argument: {}", keys[0])))
}

fn get_bool_any(args: &Value, keys: &[&str], default: bool) -> bool {
    for key in keys {
        if let Some(value) = args.get(key).and_then(|v| v.as_bool()) {
            return value;
        }
    }
    default
}

fn get_usize_any(args: &Value, keys: &[&str], default: usize) -> usize {
    for key in keys {
        if let Some(value) = args.get(key).and_then(|v| v.as_u64()) {
            return value as usize;
        }
    }
    default
}

/// Strip accidental `123: ` line-number prefixes copied from read_file.lineNumbered.
fn strip_line_number_prefixes(text: &str) -> String {
    text.lines()
        .map(|line| {
            if let Some((prefix, rest)) = line.split_once(": ") {
                if !prefix.is_empty() && prefix.chars().all(|c| c.is_ascii_digit()) {
                    return rest.to_string();
                }
            }
            line.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn snapshot_before_write(
    session_id: Option<&str>,
    resolved: &std::path::Path,
    path_arg: &str,
    existing: &str,
) {
    let Some(sid) = session_id else {
        return;
    };
    let snapshot_id = crate::commands::snapshots::save_snapshot_internal(
        path_arg,
        &atomic_write::compute_hash(existing),
        existing,
        "ai-edit",
    )
    .unwrap_or(0);
    record_snapshot(
        sid,
        resolved.to_string_lossy().to_string(),
        snapshot_id,
        existing.to_string(),
    );
}

fn get_usize(args: &Value, key: &str, default: usize) -> usize {
    args.get(key)
        .and_then(|v| v.as_u64())
        .map(|n| n as usize)
        .unwrap_or(default)
}

fn exec_list_dir(root: &str, args: &Value) -> AgentToolResponse {
    let path_arg = args
        .get("path")
        .or_else(|| args.get("filePath"))
        .or_else(|| args.get("file_path"))
        .and_then(|v| v.as_str())
        .unwrap_or(".");
    let recursive = get_bool_any(args, &["recursive"], false);
    let max_depth = get_usize_any(args, &["maxDepth", "max_depth"], 5);

    let resolved = match resolve_read_path(root, path_arg).and_then(|p| {
        check_read_policy(&p)?;
        Ok(p)
    }) {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    if !resolved.is_dir() {
        return err_result(format!("not a directory: {}", path_arg));
    }

    let mut entries = Vec::new();
    if recursive {
        for entry in WalkDir::new(&resolved)
            .min_depth(1)
            .max_depth(max_depth)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let p = entry.path();
            if check_read_policy(p).is_err() {
                continue;
            }
            let rel = p
                .strip_prefix(root)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            entries.push(json!({
                "path": rel,
                "isDir": p.is_dir(),
                "name": p.file_name().and_then(|n| n.to_str()).unwrap_or(""),
            }));
        }
    } else {
        let read = match std::fs::read_dir(&resolved) {
            Ok(r) => r,
            Err(e) => return err_result(e.to_string()),
        };
        for entry in read.filter_map(|e| e.ok()) {
            let p = entry.path();
            if check_read_policy(&p).is_err() {
                continue;
            }
            let rel = p
                .strip_prefix(root)
                .unwrap_or(&p)
                .to_string_lossy()
                .replace('\\', "/");
            entries.push(json!({
                "path": rel,
                "isDir": p.is_dir(),
                "name": entry.file_name().to_string_lossy(),
            }));
        }
    }

    let (text, truncated) = truncate_output(&serde_json::to_string_pretty(&entries).unwrap_or_default());
    ok_result(json!({ "entries": entries, "output": text }), truncated)
}

fn exec_read_file(root: &str, args: &Value) -> AgentToolResponse {
    let path_arg = match get_str_any(args, &["path", "filePath", "file_path"]) {
        Ok(p) => p,
        Err(_) => return err_result("missing argument: path"),
    };
    if path_arg.trim().is_empty() {
        return err_result("empty path argument");
    }

    let resolved = match resolve_read_path(root, &path_arg).and_then(|p| {
        check_read_policy(&p)?;
        Ok(p)
    }) {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    if resolved.is_dir() {
        let mut names = Vec::new();
        if let Ok(read) = std::fs::read_dir(&resolved) {
            for entry in read.filter_map(|e| e.ok()) {
                names.push(entry.file_name().to_string_lossy().to_string());
            }
        }
        names.sort();
        let listing = names.join("\n");
        let (text, truncated) = truncate_output(&listing);
        return ok_result(
            json!({ "isDir": true, "content": text, "path": path_arg }),
            truncated,
        );
    }

    if is_binary_file(&resolved) {
        return err_result("binary file cannot be read as text");
    }

    let content = match std::fs::read_to_string(&resolved) {
        Ok(c) => c,
        Err(e) => return err_result(format!("read failed: {e}")),
    };

    let offset = get_usize_any(args, &["offset"], 1).max(1);
    let limit = get_usize_any(args, &["limit"], 2000).max(1);

    let all_lines: Vec<&str> = content.lines().collect();
    let total_lines = all_lines.len();
    let start_idx = offset - 1;
    if start_idx >= total_lines && total_lines > 0 {
        return err_result(format!(
            "offset {offset} is out of range for this file ({total_lines} lines)"
        ));
    }

    let slice = if total_lines == 0 {
        &[][..]
    } else {
        let end_idx = (start_idx + limit).min(total_lines);
        &all_lines[start_idx..end_idx]
    };

    let sliced_content = slice.join("\n");
    let (text, truncated_by_size) = truncate_output(&sliced_content);
    let line_numbered: String = text
        .lines()
        .enumerate()
        .map(|(i, line)| format!("{}: {line}", i + offset))
        .collect::<Vec<_>>()
        .join("\n");

    let last_line = if slice.is_empty() {
        offset
    } else {
        offset + slice.len() - 1
    };
    let has_more = last_line < total_lines;
    let next_offset = last_line + 1;

    let hint = if has_more {
        format!(
            "Showing lines {offset}-{last_line} of {total_lines}. Use offset={next_offset} to continue."
        )
    } else if truncated_by_size {
        "content was truncated due to output limits; read smaller sections".to_string()
    } else {
        format!("End of file - total {total_lines} lines")
    };

    ok_result(
        json!({
            "path": path_arg,
            "content": text,
            "lineNumbered": line_numbered,
            "totalLines": total_lines,
            "totalBytes": content.len(),
            "offset": offset,
            "limit": limit,
            "hasMore": has_more,
            "truncated": truncated_by_size || has_more,
            "hint": hint,
        }),
        truncated_by_size || has_more,
    )
}

fn is_binary_file(path: &Path) -> bool {
    if let Some(ext) = extension_from_path(path) {
        if is_supported_extension(&ext) {
            return false;
        }
    }
    if let Ok(bytes) = std::fs::read(path) {
        return bytes.iter().take(8192).any(|&b| b == 0);
    }
    true
}

fn exec_write_file(
    root: &str,
    args: &Value,
    session_id: Option<&str>,
) -> AgentToolResponse {
    let path_arg = match get_str_any(args, &["path", "filePath", "file_path"]) {
        Ok(p) => p,
        Err(_) => return err_result("missing argument: path"),
    };
    if path_arg.trim().is_empty() {
        return err_result("empty path argument");
    }
    let content = match get_str_any(args, &["content", "text"]) {
        Ok(c) => c,
        Err(_) => return err_result("missing argument: content"),
    };
    let append = get_bool_any(args, &["append"], false);
    let create = get_bool_any(args, &["createIfMissing", "create_if_missing"], true);
    let base_hash = args
        .get("baseHash")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    let resolved = match resolve_write_path(root, &path_arg).and_then(|p| {
        check_write_policy(&p, create)?;
        Ok(p)
    }) {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    let _guard = write_guard();

    let before_content = if resolved.exists() {
        if let Ok((existing, hash, _)) = atomic_write::read_file_with_meta(&resolved) {
            if !base_hash.is_empty() && hash != base_hash {
                return err_result("file conflict: disk content changed since last read");
            }
            snapshot_before_write(session_id, &resolved, &path_arg, &existing);
            existing
        } else {
            String::new()
        }
    } else {
        if create {
            if let Some(sid) = session_id {
                record_snapshot(
                    sid,
                    resolved.to_string_lossy().to_string(),
                    0,
                    String::new(),
                );
            }
        } else {
            return err_result("file does not exist and createIfMissing is false");
        }
        String::new()
    };

    let final_content = if append && resolved.exists() {
        format!("{before_content}{content}")
    } else {
        content
    };

    if let Err(e) = atomic_write::atomic_write(&resolved, &final_content) {
        return err_result(e.to_string());
    }

    let path_str = resolved.to_string_lossy().to_string();
    let _ = upsert_index_sync(&path_str, &final_content);

    tracing::info!(
        target: "agent",
        "write_file succeeded: path={} bytes={} append={}",
        path_arg,
        final_content.len(),
        append
    );
    ok_result(
        json!({
            "path": path_arg,
            "beforeContent": before_content,
            "afterContent": final_content,
            "newHash": atomic_write::compute_hash(&final_content),
            "bytesWritten": final_content.len(),
            "appended": append,
        }),
        false,
    )
}

fn exec_edit_file(root: &str, args: &Value, session_id: Option<&str>) -> AgentToolResponse {
    let path_arg = match get_str_any(args, &["path", "filePath", "file_path"]) {
        Ok(p) => p,
        Err(_) => return err_result("missing argument: path"),
    };
    if path_arg.trim().is_empty() {
        return err_result("empty path argument");
    }

    let resolved = match resolve_write_path(root, &path_arg).and_then(|p| {
        check_write_policy(&p, false)?;
        Ok(p)
    }) {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    if !resolved.exists() {
        return err_result("file not found");
    }

    let _guard = write_guard();

    let (existing, _, _) = match atomic_write::read_file_with_meta(&resolved) {
        Ok(v) => v,
        Err(e) => return err_result(e.to_string()),
    };

    snapshot_before_write(session_id, &resolved, &path_arg, &existing);

    let new_content = if args.get("startLine").is_some() || args.get("start_line").is_some() {
        let start = get_usize_any(args, &["startLine", "start_line"], 1);
        let end = get_usize_any(args, &["endLine", "end_line"], start);
        let replacement = get_str_any(args, &["newContent", "new_content"]).unwrap_or_default();
        match apply_line_range(&existing, start, end, &replacement) {
            Ok(c) => c,
            Err(e) => return err_result(e.to_string()),
        }
    } else {
        let old_string = match get_str_any(args, &["oldString", "old_string"]) {
            Ok(s) => strip_line_number_prefixes(&s),
            Err(e) => return err_result(e.to_string()),
        };
        let new_string = match get_str_any(args, &["newString", "new_string"]) {
            Ok(s) => s,
            Err(e) => return err_result(e.to_string()),
        };
        let replace_all = get_bool_any(args, &["replaceAll", "replace_all"], false);
        match apply_search_replace(&existing, &old_string, &new_string, replace_all) {
            Ok(c) => c,
            Err(e) => return err_result(e.to_string()),
        }
    };

    if let Err(e) = atomic_write::atomic_write(&resolved, &new_content) {
        return err_result(e.to_string());
    }

    let diff = compute_unified_diff(&path_arg, &existing, &new_content);
    let path_str = resolved.to_string_lossy().to_string();
    let _ = upsert_index_sync(&path_str, &new_content);

    tracing::info!(
        target: "agent",
        "edit_file succeeded: path={} bytes={}",
        path_arg,
        new_content.len()
    );
    ok_result(
        json!({
            "path": path_arg,
            "beforeContent": existing,
            "afterContent": new_content,
            "newHash": atomic_write::compute_hash(&new_content),
            "diff": diff,
        }),
        false,
    )
}

fn exec_apply_patch(
    root: &str,
    args: &Value,
    session_id: Option<&str>,
) -> AgentToolResponse {
    let patch = match get_str(args, "patch") {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    let files_array = match args.get("files").and_then(|v| v.as_array()) {
        Some(a) => a,
        None => return err_result("missing files array"),
    };

    let mut file_map: HashMap<String, String> = HashMap::new();
    for item in files_array {
        let path = match item
            .get("path")
            .or_else(|| item.get("filePath"))
            .or_else(|| item.get("file_path"))
            .and_then(|v| v.as_str())
        {
            Some(p) => p,
            None => continue,
        };
        let resolved = match resolve_write_path(root, path) {
            Ok(p) => p,
            Err(e) => return err_result(e.to_string()),
        };
        if !resolved.exists() {
            file_map.insert(path.to_string(), String::new());
            continue;
        }
        let content = match std::fs::read_to_string(&resolved) {
            Ok(c) => c,
            Err(e) => return err_result(e.to_string()),
        };
        file_map.insert(path.to_string(), content);
    }

    let updated = match apply_unified_diff(&file_map, &patch) {
        Ok(m) => m,
        Err(e) => return err_result(e.to_string()),
    };

    let _guard = write_guard();

    let mut written = Vec::new();
    let mut file_changes = Vec::new();
    for (path, content) in &updated {
        let before_content = file_map.get(path).cloned().unwrap_or_default();
        let resolved = match resolve_write_path(root, path).and_then(|p| {
            check_write_policy(&p, true)?;
            Ok(p)
        }) {
            Ok(p) => p,
            Err(e) => return err_result(e.to_string()),
        };

        if resolved.exists() {
            if let Ok((existing, _, _)) = atomic_write::read_file_with_meta(&resolved) {
                snapshot_before_write(session_id, &resolved, path, &existing);
            }
        } else if let Some(sid) = session_id {
            record_snapshot(
                sid,
                resolved.to_string_lossy().to_string(),
                0,
                String::new(),
            );
        }

        if let Err(e) = atomic_write::atomic_write(&resolved, content) {
            return err_result(e.to_string());
        }
        let _ = upsert_index_sync(&resolved.to_string_lossy(), content);
        written.push(path.clone());
        file_changes.push(json!({
            "path": path,
            "beforeContent": before_content,
            "afterContent": content,
        }));
    }

    tracing::info!(
        target: "agent",
        "apply_patch succeeded: files={}",
        written.len()
    );
    ok_result(json!({ "written": written, "fileChanges": file_changes }), false)
}

fn exec_glob_files(root: &str, args: &Value) -> AgentToolResponse {
    let pattern_str = match get_str(args, "pattern") {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };
    let max_results = get_usize_any(args, &["maxResults", "max_results"], 100);

    let pattern = match Pattern::new(&pattern_str) {
        Ok(p) => p,
        Err(e) => return err_result(format!("invalid glob: {e}")),
    };

    let root_path = match resolve_path(root, ".") {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    let mut matches = Vec::new();
    for entry in WalkDir::new(&root_path)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if matches.len() >= max_results {
            break;
        }
        let p = entry.path();
        if p.is_file() && check_read_policy(p).is_ok() {
            let rel = p
                .strip_prefix(root)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            if pattern.matches(&rel) {
                matches.push(rel);
            }
        }
    }

    ok_result(json!({ "matches": matches }), false)
}

fn exec_grep_content(root: &str, args: &Value) -> AgentToolResponse {
    let pattern_str = match get_str(args, "pattern") {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };
    let path_arg = args
        .get("path")
        .or_else(|| args.get("filePath"))
        .and_then(|v| v.as_str())
        .unwrap_or(".");
    let max_results = get_usize_any(args, &["maxResults", "max_results"], 50);

    let re = match Regex::new(&pattern_str) {
        Ok(r) => r,
        Err(e) => return err_result(format!("invalid regex: {e}")),
    };

    let resolved = match resolve_read_path(root, path_arg) {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    if resolved.is_file() {
        return grep_single_file(&resolved, path_arg, &re, max_results);
    }

    let mut hits = Vec::new();
    for entry in WalkDir::new(&resolved).into_iter().filter_map(|e| e.ok()) {
        let p = entry.path();
        if !p.is_file() || check_read_policy(p).is_err() || is_binary_file(p) {
            continue;
        }
        let rel = p
            .strip_prefix(root)
            .unwrap_or(p)
            .to_string_lossy()
            .replace('\\', "/");
        if let Ok(content) = std::fs::read_to_string(p) {
            for (i, line) in content.lines().enumerate() {
                if re.is_match(line) {
                    hits.push(json!({
                        "path": rel,
                        "line": i + 1,
                        "text": line,
                    }));
                    if hits.len() >= max_results {
                        break;
                    }
                }
            }
        }
        if hits.len() >= max_results {
            break;
        }
    }

    ok_result(json!({ "hits": hits }), false)
}

fn grep_single_file(path: &Path, path_arg: &str, re: &Regex, max_results: usize) -> AgentToolResponse {
    if check_read_policy(path).is_err() || is_binary_file(path) {
        return err_result("cannot grep file");
    }
    let content = match std::fs::read_to_string(path) {
        Ok(c) => c,
        Err(e) => return err_result(e.to_string()),
    };
    let mut hits = Vec::new();
    for (i, line) in content.lines().enumerate() {
        if re.is_match(line) {
            hits.push(json!({
                "path": path_arg,
                "line": i + 1,
                "text": line,
            }));
            if hits.len() >= max_results {
                break;
            }
        }
    }
    ok_result(json!({ "hits": hits }), false)
}

fn exec_search_workspace(args: &Value) -> AgentToolResponse {
    let query = match get_str(args, "query") {
        Ok(q) => q,
        Err(e) => return err_result(e.to_string()),
    };
    let limit = get_usize(args, "limit", 20);

    let hits = match crate::commands::search::search_internal(&query, limit) {
        Ok(h) => h,
        Err(e) => return err_result(e.to_string()),
    };

    let json_hits: Vec<Value> = hits
        .iter()
        .map(|h| {
            json!({
                "path": h.path,
                "snippet": h.snippet,
                "score": h.score,
            })
        })
        .collect();

    ok_result(json!({ "hits": json_hits }), false)
}

fn exec_run_shell(root: &str, args: &Value, shell_enabled: bool) -> AgentToolResponse {
    if !shell_enabled {
        return err_result("shell tool is disabled; enable in AI settings");
    }

    let command = match get_str(args, "command") {
        Ok(c) => c,
        Err(e) => return err_result(e.to_string()),
    };

    let root_path = match resolve_path(root, ".") {
        Ok(p) => p,
        Err(e) => return err_result(e.to_string()),
    };

    let timeout = Duration::from_secs(30);

    #[cfg(target_os = "windows")]
    let shell_cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd");
        c.creation_flags(0x08000000);
        c.args(["/C", &command]);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let shell_cmd = {
        let mut c = Command::new("sh");
        c.args(["-c", &command]);
        c
    };

    let mut cmd = shell_cmd;
    cmd.current_dir(&root_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(cmd.output());
    });

    let output = match rx.recv_timeout(timeout) {
        Ok(Ok(o)) => o,
        Ok(Err(e)) => return err_result(format!("shell failed: {e}")),
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            return err_result("shell command timed out after 30s");
        }
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            return err_result("shell command failed to start");
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{stdout}{stderr}");
    let (text, truncated) = truncate_output(&combined);

    let cmd_preview: String = command.chars().take(40).collect();
    tracing::info!(
        target: "agent",
        "run_shell completed: exit_code={:?} cmd_len={} cmd_preview={cmd_preview}",
        output.status.code(),
        command.len()
    );

    ok_result(
        json!({
            "exitCode": output.status.code(),
            "output": text,
        }),
        truncated,
    )
}

fn upsert_index_sync(path: &str, content: &str) -> AppResult<()> {
    let global = crate::commands::search::search_index_lock();
    let guard = global.lock().unwrap();
    if let Some(index) = guard.as_ref() {
        index.upsert_doc(path, content)?;
    }
    Ok(())
}
