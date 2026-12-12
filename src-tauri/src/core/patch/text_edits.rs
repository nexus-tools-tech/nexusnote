use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NewlineStyle {
    Lf,
    CrLf,
}

pub fn sniff_newline_style(text: &str) -> NewlineStyle {
    if text.contains("\r\n") {
        NewlineStyle::CrLf
    } else {
        NewlineStyle::Lf
    }
}

pub fn unify_newlines(text: &str) -> String {
    text.replace("\r\n", "\n")
}

pub fn restore_newlines(text: &str, style: NewlineStyle) -> String {
    match style {
        NewlineStyle::Lf => text.to_string(),
        NewlineStyle::CrLf => text.replace('\n', "\r\n"),
    }
}

/// Remove accidental `123| ` line prefixes copied from read_file numbered output.
pub fn strip_line_number_prefixes(text: &str) -> String {
    text.lines()
        .map(|line| {
            if let Some(rest) = line.strip_prefix('|') {
                if let Some((num_part, content)) = line.split_once('|') {
                    if num_part.trim().chars().all(|c| c.is_ascii_digit())
                        && num_part.trim().len() <= 6
                    {
                        return content.trim_start().to_string();
                    }
                }
            }
            if let Some((prefix, rest)) = line.split_once('|') {
                if prefix.trim().chars().all(|c| c.is_ascii_digit()) && prefix.trim().len() <= 6 {
                    return rest.trim_start().to_string();
                }
            }
            line.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn trim_each_line(text: &str) -> String {
    text.lines()
        .map(|l| l.trim())
        .collect::<Vec<_>>()
        .join("\n")
}

fn strip_common_indent(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return String::new();
    }
    let mut min_indent = usize::MAX;
    for line in &lines {
        if line.trim().is_empty() {
            continue;
        }
        let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').count();
        min_indent = min_indent.min(indent);
    }
    if min_indent == usize::MAX || min_indent == 0 {
        return text.to_string();
    }
    lines
        .iter()
        .map(|line| {
            if line.len() >= min_indent {
                &line[min_indent..]
            } else {
                *line
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Collect candidate substrings in the file that may correspond to `needle`.
fn candidate_spans(content: &str, needle: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut push_unique = |s: String| {
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    };

    push_unique(needle.to_string());

    let stripped = strip_line_number_prefixes(needle);
    if stripped != needle {
        push_unique(stripped.clone());
    }

    let trimmed = needle.trim().to_string();
    if trimmed != needle {
        push_unique(trimmed.clone());
    }

    let unified_needle = unify_newlines(needle);
    if unified_needle != needle {
        push_unique(unified_needle.clone());
    }

    let line_trimmed = trim_each_line(&unified_needle);
    push_unique(line_trimmed.clone());

    let collapsed = collapse_whitespace(&unified_needle);
    push_unique(collapsed);

    let dedented = strip_common_indent(&unified_needle);
    push_unique(dedented.clone());

    // Block bounded by first/last non-empty lines (head-tail anchor)
    let needle_lines: Vec<&str> = unified_needle.lines().collect();
    if needle_lines.len() >= 2 {
        let first = needle_lines
            .iter()
            .find(|l| !l.trim().is_empty())
            .map(|l| l.trim())
            .unwrap_or("");
        let last = needle_lines
            .iter()
            .rev()
            .find(|l| !l.trim().is_empty())
            .map(|l| l.trim())
            .unwrap_or("");
        if !first.is_empty() && !last.is_empty() {
            let content_lines: Vec<&str> = content.lines().collect();
            for i in 0..content_lines.len() {
                if content_lines[i].trim() != first {
                    continue;
                }
                for j in i..content_lines.len() {
                    if content_lines[j].trim() == last {
                        let block = content_lines[i..=j].join("\n");
                        push_unique(block);
                        break;
                    }
                }
            }
        }
    }

    // Whitespace-normalized sliding window
    if !collapsed.is_empty() {
        let content_lines: Vec<&str> = content.lines().collect();
        let needle_line_count = unified_needle.lines().count().max(1);
        for i in 0..content_lines.len().saturating_sub(needle_line_count.saturating_sub(1)) {
            let end = (i + needle_line_count).min(content_lines.len());
            let block = content_lines[i..end].join("\n");
            if collapse_whitespace(&block) == collapsed {
                push_unique(block);
            }
        }
    }

    out
}

/// Replace a unique occurrence in `content`, trying tolerant matching strategies.
pub fn substitute_unique(
    content: &str,
    needle: &str,
    replacement: &str,
    replace_every: bool,
) -> AppResult<String> {
    if needle.is_empty() {
        return Err(AppError::Agent("old_string must not be empty".into()));
    }
    if needle == replacement {
        return Err(AppError::Agent(
            "old_string and new_string must differ".into(),
        ));
    }

    let style = sniff_newline_style(content);
    let file = unify_newlines(content);
    let normalized_replacement = adapt_needle_newlines(replacement, style);

    let mut saw_match = false;

    for candidate in candidate_spans(&file, needle) {
        if !file.contains(&candidate) {
            continue;
        }
        saw_match = true;

        if replace_every {
            return Ok(restore_newlines(
                &file.replace(&candidate, &normalized_replacement),
                style,
            ));
        }

        let first = file.find(&candidate).unwrap_or(0);
        let last = file.rfind(&candidate).unwrap_or(first);
        if first != last {
            continue;
        }

        let mut out = String::with_capacity(file.len() + normalized_replacement.len());
        out.push_str(&file[..first]);
        out.push_str(&normalized_replacement);
        out.push_str(&file[first + candidate.len()..]);
        return Ok(restore_newlines(&out, style));
    }

    if !saw_match {
        tracing::warn!(target: "patch", "substitute_unique: needle not found");
        return Err(AppError::Agent(
            "old_string not found in file content (check whitespace, line endings, and context)"
                .into(),
        ));
    }

    tracing::warn!(target: "patch", "substitute_unique: ambiguous match");
    Err(AppError::Agent(
        "old_string matched multiple locations; include more surrounding lines or use replaceAll"
            .into(),
    ))
}

fn adapt_needle_newlines(text: &str, style: NewlineStyle) -> String {
    let unified = unify_newlines(text);
    restore_newlines(&unified, style)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_with_crlf_preserved() {
        let file = "## Title\r\n\r\nBody\r\n";
        let out = substitute_unique(file, "## Title\n\nBody", "NEW", false).unwrap();
        assert!(out.contains("\r\n"));
        assert!(out.contains("NEW"));
    }

    #[test]
    fn tolerates_trimmed_needle() {
        let file = "  hello world\n";
        let out = substitute_unique(file, "hello world", "bye", false).unwrap();
        assert_eq!(out, "  bye\n");
    }

    #[test]
    fn rejects_ambiguous_match() {
        let file = "foo\nfoo\n";
        let err = substitute_unique(file, "foo", "bar", false).unwrap_err();
        assert!(err.to_string().contains("multiple"));
    }

    #[test]
    fn strips_line_number_prefix_from_needle() {
        let file = "## Section\ncontent\n";
        let needle = "   1| ## Section\n   2| content";
        let out = substitute_unique(file, needle, "REPLACED", false).unwrap();
        assert_eq!(out, "REPLACED\n");
    }
}
