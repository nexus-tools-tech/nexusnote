use std::collections::HashMap;

use regex::Regex;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchFileChange {
    pub path: String,
    pub before: String,
    pub after: String,
    pub diff: String,
}

/// Compute a simple unified diff between two texts.
pub fn compute_unified_diff(path: &str, before: &str, after: &str) -> String {
    let before_lines: Vec<&str> = before.lines().collect();
    let after_lines: Vec<&str> = after.lines().collect();
    let mut out = format!("--- a/{path}\n+++ b/{path}\n");
    let max = before_lines.len().max(after_lines.len());
    for i in 0..max {
        let b = before_lines.get(i).copied().unwrap_or("");
        let a = after_lines.get(i).copied().unwrap_or("");
        if b != a {
            if !b.is_empty() {
                out.push_str(&format!("-{b}\n"));
            }
            if !a.is_empty() {
                out.push_str(&format!("+{a}\n"));
            }
        } else {
            out.push_str(&format!(" {b}\n"));
        }
    }
    out
}

/// Apply unified diff patches to a map of path -> content.
pub fn apply_unified_diff(
    files: &HashMap<String, String>,
    patch: &str,
) -> AppResult<HashMap<String, String>> {
    let mut result = files.clone();
    let sections = split_file_sections(patch);

    for (path, body) in sections {
        let original = result
            .get(&path)
            .ok_or_else(|| AppError::Agent(format!("patch references unknown file: {path}")))?;
        let updated = apply_file_patch(original, &body).map_err(|e| {
            tracing::warn!(target: "patch", "apply_unified_diff: failed path={path} err={e}");
            e
        })?;
        result.insert(path, updated);
    }

    Ok(result)
}

fn split_file_sections(patch: &str) -> Vec<(String, String)> {
    let mut sections: Vec<(String, String)> = Vec::new();
    let mut current_path: Option<String> = None;
    let mut body: Vec<String> = Vec::new();

    for line in patch.lines() {
        if let Some(path) = line.strip_prefix("--- a/") {
            if let Some(prev) = current_path.take() {
                sections.push((prev, body.join("\n")));
                body.clear();
            }
            current_path = Some(path.to_string());
            continue;
        }
        if current_path.is_some() && !line.starts_with("+++ b/") {
            body.push(line.to_string());
        }
    }

    if let Some(path) = current_path {
        sections.push((path, body.join("\n")));
    }

    sections
}

fn apply_file_patch(original: &str, section_body: &str) -> AppResult<String> {
    let mut lines: Vec<String> = original.lines().map(String::from).collect();
    let hunks = parse_hunks(section_body)?;

    if hunks.is_empty() {
        return Err(AppError::Agent("patch contains no hunks".into()));
    }

    // Apply from bottom to top so line indices stay valid.
    for hunk in hunks.iter().rev() {
        let pos = locate_hunk(&lines, hunk)?;
        let remove_len = hunk
            .lines
            .iter()
            .filter(|l| matches!(l, HunkLine::Context(_) | HunkLine::Remove(_)))
            .count();
        let replacement: Vec<String> = hunk
            .lines
            .iter()
            .filter_map(|l| match l {
                HunkLine::Context(s) | HunkLine::Add(s) => Some(s.clone()),
                HunkLine::Remove(_) => None,
            })
            .collect();
        if pos + remove_len > lines.len() {
            return Err(AppError::Agent("patch hunk extends past end of file".into()));
        }
        lines.splice(pos..pos + remove_len, replacement);
    }

    let mut out = lines.join("\n");
    if original.ends_with('\n') && !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    Ok(out)
}

#[derive(Debug, Clone)]
struct ParsedHunk {
    old_start: usize,
    lines: Vec<HunkLine>,
}

#[derive(Debug, Clone)]
enum HunkLine {
    Context(String),
    Remove(String),
    Add(String),
}

fn parse_hunks(section_body: &str) -> AppResult<Vec<ParsedHunk>> {
    let header_re =
        Regex::new(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@").expect("valid hunk regex");
    let mut hunks: Vec<ParsedHunk> = Vec::new();
    let mut current: Option<ParsedHunk> = None;

    for line in section_body.lines() {
        if let Some(caps) = header_re.captures(line) {
            if let Some(hunk) = current.take() {
                hunks.push(hunk);
            }
            let old_start: usize = caps
                .get(1)
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(1)
                .max(1);
            current = Some(ParsedHunk {
                old_start,
                lines: Vec::new(),
            });
            continue;
        }

        let Some(hunk) = current.as_mut() else {
            continue;
        };

        if line.starts_with('+') && !line.starts_with("+++") {
            hunk.lines.push(HunkLine::Add(line[1..].to_string()));
        } else if line.starts_with('-') && !line.starts_with("---") {
            hunk.lines.push(HunkLine::Remove(line[1..].to_string()));
        } else if line.starts_with(' ') {
            hunk.lines.push(HunkLine::Context(line[1..].to_string()));
        }
    }

    if let Some(hunk) = current {
        hunks.push(hunk);
    }

    Ok(hunks)
}

fn locate_hunk(lines: &[String], hunk: &ParsedHunk) -> AppResult<usize> {
    let expected: Vec<&str> = hunk
        .lines
        .iter()
        .filter_map(|l| match l {
            HunkLine::Context(s) | HunkLine::Remove(s) => Some(s.as_str()),
            HunkLine::Add(_) => None,
        })
        .collect();

    if expected.is_empty() {
        return Err(AppError::Agent("patch hunk has no context to anchor".into()));
    }

    let hint = hunk.old_start.saturating_sub(1);
    if hint <= lines.len().saturating_sub(expected.len()) && lines_match_at(lines, hint, &expected) {
        return Ok(hint);
    }

    for i in 0..=lines.len().saturating_sub(expected.len()) {
        if lines_match_at(lines, i, &expected) {
            return Ok(i);
        }
    }

    Err(AppError::Agent(
        "patch hunk context not found in file; re-read file and regenerate patch".into(),
    ))
}

fn lines_match_at(lines: &[String], start: usize, expected: &[&str]) -> bool {
    expected
        .iter()
        .enumerate()
        .all(|(offset, exp)| lines.get(start + offset).map(|s| s.as_str()) == Some(*exp))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_single_hunk_in_place() {
        let original = "alpha\nbeta\ngamma\n".to_string();
        let patch = "--- a/doc.md\n+++ b/doc.md\n@@ -1,3 +1,3 @@\n alpha\n-beta\n+BETA\n gamma\n";
        let mut files = HashMap::new();
        files.insert("doc.md".to_string(), original);
        let out = apply_unified_diff(&files, patch).unwrap();
        assert_eq!(out.get("doc.md").unwrap(), "alpha\nBETA\ngamma\n");
    }

    #[test]
    fn rejects_missing_context() {
        let original = "one\ntwo\n".to_string();
        let patch = "--- a/a.md\n+++ b/a.md\n@@ -1,1 +1,1 @@\n -missing\n+found\n";
        let mut files = HashMap::new();
        files.insert("a.md".to_string(), original);
        assert!(apply_unified_diff(&files, patch).is_err());
    }
}
