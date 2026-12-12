use crate::core::patch::text_eol::{join_logical_lines, sniff_eol, split_logical_lines};
use crate::error::{AppError, AppResult};

/// Replace lines `start_line`..=`end_line` (1-based, inclusive) with `replacement`.
pub fn apply_line_range(
    content: &str,
    start_line: usize,
    end_line: usize,
    replacement: &str,
) -> AppResult<String> {
    if start_line == 0 || end_line == 0 || start_line > end_line {
        tracing::warn!(
            target: "patch",
            "apply_line_range: invalid range start={start_line} end={end_line}"
        );
        return Err(AppError::Agent("invalid line range".into()));
    }

    let eol = sniff_eol(content);
    let mut lines = split_logical_lines(content);

    // split_logical_lines on trailing newline produces trailing empty segment — keep parity with editors
    let had_trailing_blank = content.ends_with('\n') || content.ends_with("\r\n");
    if had_trailing_blank && lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }

    if end_line > lines.len() {
        tracing::warn!(
            target: "patch",
            "apply_line_range: end_line {end_line} exceeds file length {}",
            lines.len()
        );
        return Err(AppError::Agent(format!(
            "end_line {end_line} exceeds file length {}",
            lines.len()
        )));
    }

    let mut replacement_lines = split_logical_lines(replacement);
    if replacement_lines.last().is_some_and(|l| l.is_empty()) {
        replacement_lines.pop();
    }

    let mut out: Vec<String> = Vec::new();
    out.extend(lines[..start_line - 1].iter().cloned());
    out.extend(replacement_lines);
    out.extend(lines[end_line..].iter().cloned());

    let mut joined = join_logical_lines(&out, eol);
    if had_trailing_blank && !joined.ends_with('\n') && !joined.ends_with("\r\n") {
        joined.push_str(match eol {
            crate::core::patch::text_eol::TextEol::Lf => "\n",
            crate::core::patch::text_eol::TextEol::CrLf => "\r\n",
        });
    }
    Ok(joined)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_multiline_block() {
        let file = "a\nb\nc\nd\n";
        let out = apply_line_range(file, 2, 3, "B\nC\n").unwrap();
        assert_eq!(out, "a\nB\nC\nd\n");
    }

    #[test]
    fn preserves_crlf() {
        let file = "a\r\nb\r\nc\r\n";
        let out = apply_line_range(file, 2, 2, "B\r\n").unwrap();
        assert_eq!(out, "a\r\nB\r\nc\r\n");
    }
}
