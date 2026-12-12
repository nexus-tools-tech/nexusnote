use crate::core::patch::text_eol::{sniff_eol, split_logical_lines, to_lf, TextEol};
use crate::error::{AppError, AppResult};

/// Try multiple matching strategies before giving up (inspired by resilient edit tools).
pub fn replace_with_flex_match(
    content: &str,
    needle: &str,
    replacement: &str,
    replace_all: bool,
) -> AppResult<String> {
    if needle.is_empty() {
        tracing::warn!(target: "patch", reason = "empty_needle", "fuzzy_replace: old_string must not be empty");
        return Err(AppError::Agent("old_string must not be empty".into()));
    }
    if needle == replacement {
        tracing::warn!(target: "patch", reason = "identical_strings", needle_len = needle.len(), "fuzzy_replace: old_string and new_string are identical");
        return Err(AppError::Agent("old_string and new_string are identical".into()));
    }

    let file_eol = sniff_eol(content);
    let normalized_content = to_lf(content);
    let normalized_needle = to_lf(needle);
    let normalized_replacement = to_lf(replacement);

    let mut saw_candidate = false;

    for candidate in candidate_matches(&normalized_content, &normalized_needle) {
        if !normalized_content.contains(&candidate) {
            continue;
        }
        saw_candidate = true;

        let count = normalized_content.matches(&candidate).count();
        if !replace_all && count > 1 {
            continue;
        }

        let updated = if replace_all {
            normalized_content.replace(&candidate, &normalized_replacement)
        } else {
            normalized_content.replacen(&candidate, &normalized_replacement, 1)
        };

        tracing::debug!(
            target: "patch",
            replace_all,
            candidate_len = candidate.len(),
            "fuzzy_replace: match succeeded"
        );
        return Ok(restore_eol(&updated, file_eol, content.ends_with('\n')));
    }

    if saw_candidate {
        tracing::warn!(
            target: "patch",
            reason = "ambiguous_match",
            needle_len = needle.len(),
            "fuzzy_replace: multiple matches for old_string"
        );
        return Err(AppError::Agent(
            "multiple matches for old_string; add more surrounding context or set replaceAll=true".into(),
        ));
    }

    tracing::warn!(
        target: "patch",
        reason = "not_found",
        needle_len = needle.len(),
        content_len = content.len(),
        "fuzzy_replace: old_string not found"
    );
    Err(AppError::Agent(
        "old_string not found in file; include exact whitespace/context from read_file content".into(),
    ))
}

fn restore_eol(lf_text: &str, eol: TextEol, had_trailing_newline: bool) -> String {
    let mut out = match eol {
        TextEol::Lf => lf_text.to_string(),
        TextEol::CrLf => lf_text.replace('\n', "\r\n"),
    };
    if had_trailing_newline && !out.ends_with('\n') && !out.ends_with("\r\n") {
        out.push_str(match eol {
            TextEol::Lf => "\n",
            TextEol::CrLf => "\r\n",
        });
    }
    out
}

fn candidate_matches<'a>(haystack: &'a str, needle: &'a str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |s: String| {
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    };

    push(needle.to_string());
    push(needle.trim().to_string());

    let collapsed_needle = collapse_spaces(needle);
    let collapsed_hay = collapse_spaces(haystack);
    if collapsed_hay.contains(&collapsed_needle) {
        push(rebuild_from_collapsed(haystack, needle));
    }

    if let Some(block) = find_trimmed_block(haystack, needle) {
        push(block);
    }

    if let Some(block) = find_anchor_block(haystack, needle) {
        push(block);
    }

    out
}

fn collapse_spaces(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn rebuild_from_collapsed(haystack: &str, needle: &str) -> String {
    let needle_tokens: Vec<&str> = needle.split_whitespace().collect();
    if needle_tokens.is_empty() {
        return String::new();
    }
    let hay_tokens: Vec<&str> = haystack.split_whitespace().collect();
    for window in hay_tokens.windows(needle_tokens.len()) {
        if window == needle_tokens.as_slice() {
            return window.join(" ");
        }
    }
    String::new()
}

fn find_trimmed_block(haystack: &str, needle: &str) -> Option<String> {
    let hay_lines = split_logical_lines(haystack);
    let needle_lines: Vec<String> = split_logical_lines(needle)
        .into_iter()
        .map(|l| l.trim().to_string())
        .collect();
    if needle_lines.is_empty() {
        return None;
    }
    let width = needle_lines.len();
    for i in 0..=hay_lines.len().saturating_sub(width) {
        let block: Vec<String> = hay_lines[i..i + width]
            .iter()
            .map(|l| l.trim().to_string())
            .collect();
        if block == needle_lines {
            return Some(hay_lines[i..i + width].join("\n"));
        }
    }
    None
}

fn find_anchor_block(haystack: &str, needle: &str) -> Option<String> {
    let needle_lines: Vec<String> = split_logical_lines(needle);
    if needle_lines.len() < 3 {
        return None;
    }
    let first = needle_lines.first()?.trim();
    let last = needle_lines.last()?.trim();
    if first.is_empty() || last.is_empty() {
        return None;
    }

    let hay_lines = split_logical_lines(haystack);
    for i in 0..hay_lines.len() {
        if hay_lines[i].trim() != first {
            continue;
        }
        for j in (i + 2)..hay_lines.len() {
            if hay_lines[j].trim() != last {
                continue;
            }
            if j - i + 1 != needle_lines.len() {
                continue;
            }
            let mut matched = 0;
            let mut checked = 0;
            for k in 1..needle_lines.len() - 1 {
                let a = hay_lines[i + k].trim();
                let b = needle_lines[k].trim();
                if a.is_empty() && b.is_empty() {
                    continue;
                }
                checked += 1;
                if a == b {
                    matched += 1;
                }
            }
            if checked == 0 || matched * 2 >= checked {
                return Some(hay_lines[i..=j].join("\n"));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_with_crlf_file() {
        let file = "## Title\r\n\r\nBody\r\n";
        let out = replace_with_flex_match(file, "## Title\n\nBody", "## Title\r\n\r\nNew\r\n", false).unwrap();
        assert!(out.contains("New"));
    }

    #[test]
    fn replaces_trimmed_block() {
        let file = "  alpha\n  beta\n  gamma\n";
        let out = replace_with_flex_match(file, "alpha\nbeta", "ALPHA\nBETA", false).unwrap();
        assert!(out.contains("ALPHA"));
        assert!(out.contains("gamma"));
    }

    #[test]
    fn errors_on_ambiguous_match() {
        let file = "foo bar\nfoo bar\n";
        let err = replace_with_flex_match(file, "foo bar", "baz", false);
        assert!(err.is_err());
    }
}
