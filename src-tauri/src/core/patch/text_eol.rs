/// Line-ending helpers for patch operations.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextEol {
    Lf,
    CrLf,
}

pub fn sniff_eol(text: &str) -> TextEol {
    if text.contains("\r\n") {
        TextEol::CrLf
    } else {
        TextEol::Lf
    }
}

pub fn to_lf(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

pub fn from_lf(text: &str, eol: TextEol) -> String {
    match eol {
        TextEol::Lf => text.to_string(),
        TextEol::CrLf => text.replace('\n', "\r\n"),
    }
}

pub fn split_logical_lines(text: &str) -> Vec<String> {
    to_lf(text)
        .split('\n')
        .map(|s| s.to_string())
        .collect()
}

pub fn join_logical_lines(lines: &[String], eol: TextEol) -> String {
    let joined = lines.join("\n");
    from_lf(&joined, eol)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_crlf() {
        let raw = "a\r\nb\r\n";
        let eol = sniff_eol(raw);
        assert_eq!(eol, TextEol::CrLf);
        let lines = split_logical_lines(raw);
        assert_eq!(lines, vec!["a", "b", ""]);
        let back = join_logical_lines(&lines, eol);
        assert_eq!(back, raw);
    }
}
