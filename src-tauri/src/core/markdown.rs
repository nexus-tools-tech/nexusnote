use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

use regex::Regex;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenderOpts {
    pub gfm: bool,
    pub math: bool,
    pub sanitize: bool,
}

impl Default for RenderOpts {
    fn default() -> Self {
        Self {
            gfm: true,
            math: true,
            sanitize: true,
        }
    }
}

/// Render Markdown content to HTML using comrak (the single source of truth for semantic parsing).
///
/// This is the ONLY function that converts Markdown to HTML for preview and export.
/// In-editor WYSIWYG editing is powered by Milkdown Crepe (ProseMirror),
/// while plain text files use CodeMirror 6.
///
/// ## Feature coverage
///
/// - **Footnotes**: Fully supported via comrak GFM extension (`extension.footnotes = true`).
///   Produces `<section class="footnotes">` with backlinks.
/// - **Citations** (`@key` / `[@key]`): Not supported by comrak. Citations are passed through
///   as raw text in the HTML output and intended to be processed by a Pandoc/citeproc sidecar
///   in the export pipeline.
/// - **Math**: comrak `math_dollars`/`math_code` extensions wrap LaTeX in spans with
///   `katex-inline`/`katex-display` CSS classes for downstream KaTeX rendering.
///
/// @see docs/parser-divergence-registry.md
/// @see docs/rendering/preview-behavior-spec.md
fn escape_html_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Preprocess wiki links `[[target]]` / `[[target|label]]` into Markdown links.
pub fn preprocess_wiki_links(content: &str) -> String {
    let re = regex::Regex::new(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]").unwrap();
    re.replace_all(content, |caps: &regex::Captures| {
        let target = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let label = caps
            .get(2)
            .map(|m| m.as_str())
            .unwrap_or(target);
        format!("[{}]({})", label, target)
    })
    .into_owned()
}

/// Expand `[TOC]` placeholder into an HTML table-of-contents nav block.
pub fn expand_toc_placeholder(content: &str) -> String {
    let re = regex::Regex::new(r"(?m)^\s*\[TOC\]\s*$").unwrap();
    if !re.is_match(content) {
        return content.to_string();
    }

    let mut headings: Vec<(u8, String)> = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed == "[TOC]" {
            continue;
        }
        let hashes = trimmed.chars().take_while(|c| *c == '#').count();
        if hashes >= 1 && hashes <= 6 {
            let title = trimmed.chars().skip(hashes).collect::<String>().trim().to_string();
            if !title.is_empty() {
                headings.push((hashes as u8, title));
            }
        }
    }

    let mut toc = String::from("<nav class=\"table-of-contents\"><ul>\n");
    for (level, title) in headings {
        let slug = title
            .to_lowercase()
            .replace(|c: char| !c.is_alphanumeric(), "-");
        toc.push_str(&format!(
            "<li class=\"toc-h{}\"><a href=\"#{}\">{}</a></li>\n",
            level,
            slug,
            escape_html_text(&title)
        ));
    }
    toc.push_str("</ul></nav>");

    re.replace_all(content, toc).into_owned()
}

/// Full preprocess pipeline before comrak rendering.
pub fn preprocess_markdown(content: &str) -> String {
    let with_wiki = preprocess_wiki_links(content);
    expand_toc_placeholder(&with_wiki)
}

pub fn render_html(content: &str, opts: &RenderOpts) -> AppResult<String> {
    let content = preprocess_markdown(content);
    let mut options = comrak::ComrakOptions::default();

    // GFM extensions
    if opts.gfm {
        options.extension.strikethrough = true;
        options.extension.table = true;
        options.extension.tasklist = true;
        options.extension.autolink = true;
        options.extension.tagfilter = true;
        options.extension.footnotes = true;
        options.extension.description_lists = true;
        // Deliberately NOT enabling `options.extension.underline`: in comrak
        // 0.29 that extension redefines `__x__` from <strong> to <u>, which
        // rewrites existing documents (caught by all-features golden). The
        // editor therefore offers no underline mark: `++u++` has no comrak
        // mapping (would leak literally) and `<u>` is stripped by sanitize.
        // See test_strong_double_underscore_stays_strong below.
    }

    // Math support (LaTeX delimiters)
    if opts.math {
        options.extension.math_dollars = true;
        options.extension.math_code = true;
    }

    // Safety: never output raw HTML in production rendering
    // DOMPurify on frontend provides second layer of defense
    options.render.unsafe_ = !opts.sanitize;

    // Use github-like rendering
    options.render.hardbreaks = false;
    options.render.github_pre_lang = true;
    options.render.full_info_string = true;

    let html = comrak::markdown_to_html(&content, &options);
    tracing::trace!(
        target: "markdown",
        "render_html: input_chars={} output_chars={}",
        content.len(),
        html.len()
    );

    // Post-process math placeholders: convert comrak's data-math-style spans
    // to semantic CSS classes for KaTeX rendering (Phase 5).
    let html = html
        .replace(
            r#"<span data-math-style="inline">"#,
            r#"<span class="katex-inline" data-math-style="inline">"#,
        )
        .replace(
            r#"<span data-math-style="display">"#,
            r#"<span class="katex-display" data-math-style="display">"#,
        );

    // allow_safe_html still strips scripts / event handlers (DOMPurify-class whitelist).
    let html = if !opts.sanitize {
        filter_unsafe_html(&html)
    } else {
        html
    };

    Ok(html)
}

/// Second-layer HTML filter used when comrak `unsafe_` is enabled.
/// Keeps trusted tags (div/span/table/…) but drops script/iframe and on* handlers.
///
/// The `regex` crate does not support backreferences, so paired tags are
/// stripped with one pattern per tag name.
pub fn filter_unsafe_html(html: &str) -> String {
    static SCRIPT: OnceLock<Regex> = OnceLock::new();
    static IFRAME: OnceLock<Regex> = OnceLock::new();
    static OBJECT: OnceLock<Regex> = OnceLock::new();
    static EMBED: OnceLock<Regex> = OnceLock::new();
    static FORM: OnceLock<Regex> = OnceLock::new();
    static VOID: OnceLock<Regex> = OnceLock::new();
    static ONATTR: OnceLock<Regex> = OnceLock::new();
    static JSURL_DQ: OnceLock<Regex> = OnceLock::new();
    static JSURL_SQ: OnceLock<Regex> = OnceLock::new();

    let script = SCRIPT.get_or_init(|| {
        Regex::new(r"(?is)<script\b[^>]*>.*?</script>").expect("script regex")
    });
    let iframe = IFRAME.get_or_init(|| {
        Regex::new(r"(?is)<iframe\b[^>]*>.*?</iframe>").expect("iframe regex")
    });
    let object = OBJECT.get_or_init(|| {
        Regex::new(r"(?is)<object\b[^>]*>.*?</object>").expect("object regex")
    });
    let embed = EMBED.get_or_init(|| {
        Regex::new(r"(?is)<embed\b[^>]*>.*?</embed>").expect("embed regex")
    });
    let form = FORM.get_or_init(|| {
        Regex::new(r"(?is)<form\b[^>]*>.*?</form>").expect("form regex")
    });
    let void_tag = VOID.get_or_init(|| {
        Regex::new(r"(?is)<(iframe|object|embed|form|script)\b[^>]*/?>").expect("void regex")
    });
    let onattr = ONATTR.get_or_init(|| {
        Regex::new(r#"(?i)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#).expect("onattr regex")
    });
    let jsurl_dq = JSURL_DQ.get_or_init(|| {
        Regex::new(r#"(?i)\s(?:href|src)\s*=\s*"\s*javascript:[^"]*""#).expect("jsurl dq regex")
    });
    let jsurl_sq = JSURL_SQ.get_or_init(|| {
        Regex::new(r"(?i)\s(?:href|src)\s*=\s*'\s*javascript:[^']*'").expect("jsurl sq regex")
    });

    let mut out = script.replace_all(html, "").into_owned();
    out = iframe.replace_all(&out, "").into_owned();
    out = object.replace_all(&out, "").into_owned();
    out = embed.replace_all(&out, "").into_owned();
    out = form.replace_all(&out, "").into_owned();
    out = void_tag.replace_all(&out, "").into_owned();
    out = onattr.replace_all(&out, "").into_owned();
    out = jsurl_dq.replace_all(&out, "").into_owned();
    out = jsurl_sq.replace_all(&out, "").into_owned();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_render_basic() {
        let html = render_html("# Hello\n\nWorld", &RenderOpts::default()).unwrap();
        assert!(html.contains("<h1>"));
        assert!(html.contains("Hello"));
        assert!(html.contains("World"));
    }

    #[test]
    fn test_render_gfm_table() {
        let md = "| a | b |\n|---|---|\n| 1 | 2 |\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<table>"));
        assert!(html.contains("<th>"));
    }

    #[test]
    fn test_render_strikethrough() {
        let md = "~~struck~~\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<del>") || html.contains("<s>"));
    }

    #[test]
    fn test_render_tasklist() {
        let md = "- [x] Done\n- [ ] Todo\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(html.contains("checked"));
    }

    // ── Golden fixture tests (round-trip fidelity) ──────────────
    //
    // Product doc §5.2: comrak is the single source of truth for semantic rendering.
    // These tests verify that each golden .md fixture produces byte-exact HTML
    // matching its .expected.html snapshot.
    //
    // To regenerate all snapshots: UPDATE_GOLDEN=1 cargo test -- core::markdown
    // To regenerate a single fixture: fn_name in UPDATE_GOLDEN env

    /// Path to a golden fixture file (.md or .expected.html).
    fn golden_path(name: &str) -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("tests")
            .join("golden")
            .join(name)
    }

    fn load_golden(name: &str) -> String {
        let path = golden_path(name);
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("Failed to read golden fixture {:?}: {}", path, e))
    }

    /// All golden fixture base names (without extension).
    /// Add new fixtures here — the test harness picks them up automatically.
    ///
    /// Note: `large-*.md` fixtures (large-100kb, large-500kb, large-1mb) exist in the
    /// golden directory but are intentionally excluded from this list. They are used
    /// by JS-only performance/benchmark tests (tests/golden/golden.test.ts filters them
    /// out with `!f.startsWith('large-')`) and are not suited for fast Rust unit tests.
    const ALL_FIXTURES: &[&str] = &[
        "simple",
        "table",
        "code-block",
        "all-features",
        "math",
        "footnotes",
        "strikethrough",
        "autolinks",
        "lists",
        "html-blocks",
        "wiki-links",
        "blockquotes",
    ];

    /// Shotgun test that verifies EVERY fixture,
    ///   (a) renders without error,
    ///   (b) produces non-empty output, and
    ///   (c) matches its .expected.html snapshot.
    #[test]
    fn golden_snapshot_match_all_fixtures() {
        let update = std::env::var("UPDATE_GOLDEN").is_ok();
        let filter = std::env::var("UPDATE_GOLDEN").unwrap_or_default();

        for &name in ALL_FIXTURES {
            if !filter.is_empty() && name != filter {
                continue;
            }
            let md = load_golden(&format!("{}.md", name));
            let html = render_html(&md, &RenderOpts::default())
                .unwrap_or_else(|e| panic!("Failed to render fixture '{}': {}", name, e));

            let expected_path = golden_path(&format!("{}.expected.html", name));

            if update {
                // Regenerate expected HTML
                std::fs::write(&expected_path, &html).unwrap_or_else(|e| {
                    panic!("Failed to write expected HTML for '{}': {}", name, e)
                });
                eprintln!("🔄 UPDATED golden snapshot: {}.expected.html", name);
                continue;
            }

            if !expected_path.exists() {
                panic!(
                    "Missing expected HTML for fixture '{}' — expected at {:?}. \
                     Run `UPDATE_GOLDEN=1 cargo test` to generate all snapshots.",
                    name, expected_path
                );
            }

            let expected = std::fs::read_to_string(&expected_path)
                .unwrap_or_else(|e| panic!("Failed to read expected HTML '{}': {}", name, e));

            // Structural comparison: normalize both outputs by stripping
            // insignificant whitespace, then compare.
            // This avoids false positives from trailing whitespace or minor formatting.
            let normalize = |s: &str| -> String {
                s.lines()
                    .map(|l| l.trim())
                    .filter(|l| !l.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n")
            };

            let actual_norm = normalize(&html);
            let expected_norm = normalize(&expected);

            assert_eq!(
                actual_norm, expected_norm,
                "Golden fixture '{}' produced different HTML than expected.\n\
                 === ACTUAL ===\n{}\n=== EXPECTED ===\n{}\n\
                 To regenerate: UPDATE_GOLDEN={} cargo test -- core::markdown",
                name, &html, &expected, name
            );
        }
    }

    /// Verify no fixture contains executable script tags (security baseline).
    #[test]
    fn golden_all_fixtures_no_script_tags() {
        for &name in ALL_FIXTURES {
            let md = load_golden(&format!("{}.md", name));
            let html = render_html(&md, &RenderOpts::default()).unwrap();
            assert!(
                !html.contains("<script>"),
                "Fixture '{}' contains <script> tag",
                name
            );
            assert!(
                !html.contains("<iframe>"),
                "Fixture '{}' contains <iframe> tag",
                name
            );
            assert!(
                !html.contains("onerror="),
                "Fixture '{}' contains onerror handler",
                name
            );
            assert!(
                !html.contains("onclick="),
                "Fixture '{}' contains onclick handler",
                name
            );
        }
    }

    /// Verify each fixture's HTML has the expected structural elements.
    #[test]
    fn golden_structural_elements_present() {
        // ── simple.md ──
        let md = load_golden("simple.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<h1>"), "simple: missing h1");
        assert!(html.contains("<h2>"), "simple: missing h2");
        assert!(html.contains("<h3>"), "simple: missing h3");
        assert!(html.contains("<strong>"), "simple: missing strong");
        assert!(html.contains("<em>"), "simple: missing em");
        assert!(html.contains("<blockquote>"), "simple: missing blockquote");
        assert!(html.contains("<code>"), "simple: missing inline code");
        assert!(html.contains("<hr"), "simple: missing hr");

        // ── table.md ──
        let md = load_golden("table.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<table>"), "table: missing table");
        assert!(html.contains("<th>"), "table: missing th");
        assert!(html.contains("left"), "table: missing alignment info");
        assert!(html.contains("center"), "table: missing center alignment");
        assert!(html.contains("right"), "table: missing right alignment");

        // ── code-block.md ──
        let md = load_golden("code-block.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(
            html.contains("typescript"),
            "code-block: missing typescript lang"
        );
        assert!(html.contains("python"), "code-block: missing python lang");
        assert!(html.contains("<pre"), "code-block: missing pre tag");

        // ── all-features.md ──
        let md = load_golden("all-features.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("checked"), "all-features: missing checkbox");
        assert!(html.contains("<table>"), "all-features: missing table");
        assert!(html.contains("<pre"), "all-features: missing pre");
        assert!(
            html.contains("<del>"),
            "all-features: missing strikethrough"
        );
        assert!(
            html.contains("<blockquote>"),
            "all-features: missing blockquote"
        );

        // ── math.md ──
        let md = load_golden("math.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(
            html.contains(r"\(E = mc^2\)") || html.contains("math"),
            "math: missing inline math"
        );

        // ── strikethrough.md ──
        let md = load_golden("strikethrough.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<del>"), "strikethrough: missing del tag");

        // ── footnotes.md ──
        let md = load_golden("footnotes.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(
            html.contains("footnotes"),
            "footnotes: missing footnotes section"
        );
        assert!(
            html.contains("fnref"),
            "footnotes: missing footnote reference"
        );

        // ── autolinks.md ──
        let md = load_golden("autolinks.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<a href"), "autolinks: missing link");
        assert!(html.contains("<img"), "autolinks: missing image");

        // ── lists.md ──
        let md = load_golden("lists.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<ol>"), "lists: missing ordered list");
        assert!(html.contains("<ul>"), "lists: missing unordered list");
        assert!(html.contains("checked"), "lists: missing task checkboxes");
        // Raw HTML (<dl>) is sanitized to "<!-- raw HTML omitted -->" in comrak 0.29
        assert!(
            html.contains("raw HTML omitted"),
            "lists: missing raw HTML block in definition list"
        );

        // ── html-blocks.md ──
        let md = load_golden("html-blocks.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        // Raw HTML is sanitized in comrak 0.29 with unsafe_=false
        assert!(
            html.contains("raw HTML omitted"),
            "html-blocks: missing sanitized raw HTML block"
        );
        assert!(
            html.contains("<!--"),
            "html-blocks: missing HTML comment from sanitization"
        );

        // ── blockquotes.md ──
        let md = load_golden("blockquotes.md");
        let html = render_html(&md, &RenderOpts::default()).unwrap();
        assert!(
            html.contains("<blockquote>"),
            "blockquotes: missing blockquote"
        );
        assert!(
            html.contains("<pre"),
            "blockquotes: missing code in blockquote"
        );
    }

    #[test]
    fn test_render_sanitize_off_allows_raw_html() {
        let md = "<div class=\"custom\">Raw HTML</div>\n";
        let opts = RenderOpts {
            sanitize: false,
            ..RenderOpts::default()
        };
        let html = render_html(md, &opts).unwrap();
        assert!(html.contains("<div"));
        assert!(html.contains("custom"));
    }

    #[test]
    fn test_render_sanitize_off_still_strips_script() {
        let md = "<div class=\"ok\">safe</div>\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n<iframe src=\"https://evil.example\"></iframe>\n<a href=\"javascript:alert(1)\">x</a>\n";
        let opts = RenderOpts {
            sanitize: false,
            ..RenderOpts::default()
        };
        let html = render_html(md, &opts).unwrap();
        assert!(html.contains("<div"));
        assert!(!html.contains("<script"));
        assert!(!html.to_lowercase().contains("onerror"));
        assert!(!html.to_lowercase().contains("<iframe"));
        assert!(!html.to_lowercase().contains("javascript:"));
    }

    #[test]
    fn test_render_sanitize_on_escapes_html() {
        let md = "<script>alert('xss')</script>\n";
        let opts = RenderOpts {
            sanitize: true,
            ..RenderOpts::default()
        };
        let html = render_html(md, &opts).unwrap();
        // When sanitize=true, comrak escapes raw HTML by default
        // The output should NOT contain executable script tags
        assert!(!html.contains("<script>"));
    }

    #[test]
    fn test_render_math_dollars() {
        let md = "$E = mc^2$\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        // With math enabled, $ delimiters are preserved for KaTeX
        assert!(html.contains("E = mc") || html.contains("math"));
    }

    #[test]
    fn test_render_block_math() {
        let md = "$$\n\\int_0^\\infty e^{-x^2} dx\n$$\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(!html.is_empty());
    }

    #[test]
    fn test_render_autolinks() {
        let md = "Visit https://example.com for more info.\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(html.contains("href"));
        assert!(html.contains("example.com"));
    }

    #[test]
    fn test_render_footnotes() {
        let md = "Text with footnote[^1].\n\n[^1]: The footnote content.\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        // Footnotes enabled in GFM mode
        assert!(!html.is_empty());
    }

    /// Guard: `__x__` must stay <strong>. Enabling comrak's `underline`
    /// extension would redefine it as <u> and rewrite existing documents.
    /// Probe-verified: `++u++` has no comrak mapping, `<u>` is omitted by
    /// sanitize, and comrak 0.29 has no `highlight` field at all.
    #[test]
    fn test_strong_double_underscore_stays_strong() {
        let md = "__bold__\n";
        let html = render_html(md, &RenderOpts::default()).unwrap();
        assert!(html.contains("<strong>"), "strong output: {}", html);
        assert!(!html.contains("<u>"), "must not become underline: {}", html);
    }
}
