use std::collections::HashSet;
use std::path::Path;

use super::kinds::{BinarySubtype, DocumentKind, TextSubtype};

fn ext_in(set: &[&str], ext: &str) -> bool {
    set.contains(&ext)
}

const MARKDOWN: &[&str] = &["md", "markdown", "mdx"];
const PLAIN: &[&str] = &["txt", "text", "log", "csv", "tsv"];
const CODE: &[&str] = &[
    "py", "rs", "ts", "tsx", "js", "jsx", "json", "yaml", "yml", "xml", "toml", "html", "htm",
    "css", "scss", "less", "sql", "sh", "bash", "zsh", "go", "java", "c", "cpp", "h", "hpp", "cs",
    "php", "rb", "swift", "kt", "lua", "r", "ini", "cfg", "conf",
];
const IMAGE: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"];
const PDF: &[&str] = &["pdf"];

pub fn extension_from_path(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
}

pub fn is_supported_extension(ext: &str) -> bool {
    let e = ext.to_lowercase();
    ext_in(MARKDOWN, &e)
        || ext_in(PLAIN, &e)
        || ext_in(CODE, &e)
        || ext_in(IMAGE, &e)
        || ext_in(PDF, &e)
}

pub fn language_from_extension(ext: &str) -> Option<String> {
    match ext.to_lowercase().as_str() {
        "py" => Some("python".into()),
        "rs" => Some("rust".into()),
        "ts" | "tsx" => Some("typescript".into()),
        "js" | "jsx" => Some("javascript".into()),
        "json" => Some("json".into()),
        "yaml" | "yml" => Some("yaml".into()),
        "xml" => Some("xml".into()),
        "toml" => Some("toml".into()),
        "html" | "htm" => Some("html".into()),
        "css" | "scss" | "less" => Some("css".into()),
        "sql" => Some("sql".into()),
        "sh" | "bash" | "zsh" => Some("shell".into()),
        "go" => Some("go".into()),
        "java" | "kt" | "cs" => Some("java".into()),
        "c" | "cpp" | "h" | "hpp" => Some("cpp".into()),
        "php" => Some("php".into()),
        "rb" => Some("ruby".into()),
        "swift" => Some("swift".into()),
        "lua" => Some("lua".into()),
        "r" => Some("r".into()),
        "md" | "markdown" | "mdx" => Some("markdown".into()),
        _ => None,
    }
}

pub fn kind_from_extension(ext: &str) -> Option<DocumentKind> {
    let e = ext.to_lowercase();
    if e == "mdx" {
        return Some(DocumentKind::Text {
            subtype: TextSubtype::Markdown,
            language: Some("mdx".into()),
        });
    }
    if ext_in(MARKDOWN, &e) {
        return Some(DocumentKind::Text {
            subtype: TextSubtype::Markdown,
            language: None,
        });
    }
    if ext_in(PLAIN, &e) {
        return Some(DocumentKind::Text {
            subtype: TextSubtype::Plain,
            language: None,
        });
    }
    if ext_in(CODE, &e) {
        return Some(DocumentKind::Text {
            subtype: TextSubtype::Code,
            language: language_from_extension(&e),
        });
    }
    if ext_in(PDF, &e) {
        return Some(DocumentKind::Binary {
            subtype: BinarySubtype::Pdf,
            mime: "application/pdf".into(),
        });
    }
    if ext_in(IMAGE, &e) {
        let mime = match e.as_str() {
            "svg" => "image/svg+xml",
            "jpg" | "jpeg" => "image/jpeg",
            "ico" => "image/x-icon",
            other => return Some(DocumentKind::Binary {
                subtype: BinarySubtype::Image,
                mime: format!("image/{other}"),
            }),
        };
        return Some(DocumentKind::Binary {
            subtype: BinarySubtype::Image,
            mime: mime.into(),
        });
    }
    None
}

pub fn all_supported_extensions() -> HashSet<String> {
    MARKDOWN
        .iter()
        .chain(PLAIN.iter())
        .chain(CODE.iter())
        .chain(IMAGE.iter())
        .chain(PDF.iter())
        .map(|s| s.to_string())
        .collect()
}
