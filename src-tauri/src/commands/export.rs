use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use crate::core::atomic_write;
use crate::core::markdown::{self, RenderOpts, preprocess_markdown};
use crate::error::{AppError, AppResult};

/// Find an available headless Chromium-compatible browser (Edge / Chrome / Chromium)
/// for high-fidelity direct PDF generation.
fn find_headless_browser() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ];
        for path_str in &candidates {
            let path = PathBuf::from(path_str);
            if path.exists() {
                return Some(path);
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let user_edge = PathBuf::from(&local_app_data).join(r"Microsoft\Edge\Application\msedge.exe");
            if user_edge.exists() {
                return Some(user_edge);
            }
            let user_chrome = PathBuf::from(&local_app_data).join(r"Google\Chrome\Application\chrome.exe");
            if user_chrome.exists() {
                return Some(user_chrome);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let candidates = [
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ];
        for path_str in &candidates {
            let path = PathBuf::from(path_str);
            if path.exists() {
                return Some(path);
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        for cmd in &["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"] {
            if let Ok(output) = Command::new("which").arg(cmd).output() {
                if output.status.success() {
                    let path_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    if !path_str.is_empty() {
                        return Some(PathBuf::from(path_str));
                    }
                }
            }
        }
    }

    None
}

/// Check if Pandoc is available (cached �?only runs once per process).
fn has_pandoc() -> bool {
    static PANDOC_CHECK: OnceLock<bool> = OnceLock::new();
    *PANDOC_CHECK.get_or_init(|| Command::new("pandoc").arg("--version").output().is_ok())
}

/// Check if wkhtmltopdf is available (cached �?only runs once per process).
/// Used for true PDF generation without print dialog.
fn has_wkhtmltopdf() -> bool {
    static WKHTML_CHECK: OnceLock<bool> = OnceLock::new();
    *WKHTML_CHECK.get_or_init(|| {
        Command::new("wkhtmltopdf")
            .arg("--version")
            .output()
            .is_ok()
    })
}

/// Export Markdown content to a file in the specified format.
///
/// Phase 1: `html` (direct) and `pdf` (HTML �?browser print).
/// Phase 4: `docx` and `latex` via Pandoc sidecar with fallback guidance.
///
/// P1: Wrapped in spawn_blocking �?comrak rendering + external process spawn
/// (wkhtmltopdf, pandoc) are heavyweight and should not block the Tauri command thread.
#[tauri::command]
pub async fn export_file(
    content: String,
    target: String,
    out_path: String,
    // Reserved for Phase 4 extensibility (e.g. page size, CSS themes, format-specific options).
    opts: HashMap<String, String>,
) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        export_file_sync(&content, &target, &out_path, &opts)
    })
    .await
    .map_err(|e| AppError::Internal(format!("export_file spawn_blocking failed: {}", e)))?
}

/// Build a full export HTML document for print preview (same pipeline as file export).
#[tauri::command]
pub async fn preview_export_html(
    content: String,
    theme: String,
    allow_safe_html: Option<bool>,
) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let allow = allow_safe_html.unwrap_or(false);
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: !allow,
        };
        let body_html = markdown::render_html(&preprocess_for_export(&content), &opts)?;
        Ok(build_html_document(&body_html, &theme))
    })
    .await
    .map_err(|e| AppError::Internal(format!("preview_export_html spawn_blocking failed: {}", e)))?
}

fn export_theme_from_opts(opts: &HashMap<String, String>) -> &str {
    match opts.get("theme").map(|s| s.as_str()) {
        Some("dark") => "dark",
        _ => "light",
    }
}

fn render_opts_from_map(opts: &HashMap<String, String>) -> RenderOpts {
    let allow_safe_html = opts
        .get("allow_safe_html")
        .map(|v| v == "true" || v == "1")
        .unwrap_or(false);
    RenderOpts {
        gfm: true,
        math: true,
        sanitize: !allow_safe_html,
    }
}

fn preprocess_for_export(content: &str) -> String {
    preprocess_markdown(content)
}

fn export_file_sync(
    content: &str,
    target: &str,
    out_path: &str,
    opts: &HashMap<String, String>,
) -> AppResult<String> {
    let theme = export_theme_from_opts(opts);
    tracing::info!(target: "export", "Export started: target={}, out_path={}", target, out_path);
    let result = match target {
        "html" => export_html(content, out_path, theme, opts),
        "pdf" => export_pdf(content, out_path, theme, opts),
        "docx" => export_pandoc(content, out_path, "docx", theme, opts),
        "latex" => export_pandoc(content, out_path, "latex", theme, opts),
        _ => {
            tracing::warn!(target: "export", "Unknown export format: {}", target);
            Err(AppError::Export(format!(
                "unknown export target: {}",
                target
            )))
        }
    };
    if let Ok(ref path) = result {
        tracing::info!(target: "export", "Export succeeded: {}", path);
    }
    result
}

/// Try to export via Pandoc sidecar. Falls back to a helpful HTML file
/// with instructions if Pandoc is not installed.
fn export_pandoc(
    content: &str,
    out_path: &str,
    format: &str,
    theme: &str,
    opts: &HashMap<String, String>,
) -> AppResult<String> {
    let processed = preprocess_for_export(content);
    // Check if pandoc is available on PATH (result cached)
    if has_pandoc() {
        // Use pandoc for conversion
        // Write markdown to temp file first
        let out_path = Path::new(out_path);
        let md_path = out_path.with_extension("md");
        let md_path_str = md_path.to_string_lossy().to_string();

        atomic_write::atomic_write(&md_path, &processed)?;

        let output = Command::new("pandoc")
            .arg(&md_path_str)
            .arg("-f")
            .arg("markdown+tex_math_dollars+footnotes")
            .arg("-t")
            .arg(format)
            .arg("-o")
            .arg(out_path)
            .arg("--standalone")
            .output()
            .map_err(|e| AppError::Export(format!("Failed to run pandoc: {}", e)))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Export(format!("Pandoc error: {}", stderr)));
        }

        // Clean up temp md file
        let _ = std::fs::remove_file(&md_path);

        Ok(out_path.to_string_lossy().to_string())
    } else {
        // Pandoc not installed �?export HTML with instructions
        let html_path = Path::new(out_path).with_extension("html");
        let html_path_str = html_path.to_string_lossy().to_string();

        // Render MD to HTML body
        let render_opts = render_opts_from_map(opts);
        let body_html = markdown::render_html(&processed, &render_opts)?;

        let install_guide = match format {
            "docx" => {
                r#"<div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:16px;margin:16px 0;">
              <h3 style="margin:0 0 8px">📦 Pandoc Required for DOCX Export</h3>
              <p>To export to <strong>.docx</strong>, install <a href="https://pandoc.org/installing.html">Pandoc</a>:</p>
              <pre style="background:#fff;padding:8px;border-radius:4px;">winget install --id JohnMacFarlane.Pandoc
# Or: choco install pandoc
# Or: scoop install pandoc</pre>
              <p style="margin:8px 0 0;font-size:0.9em;opacity:0.7;">This HTML file can be opened in Word/LibreOffice and saved as .docx.</p>
            </div>"#
            }
            "latex" => {
                r#"<div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:16px;margin:16px 0;">
              <h3 style="margin:0 0 8px">📦 Pandoc Required for LaTeX Export</h3>
              <p>To export to <strong>.tex</strong>, install <a href="https://pandoc.org/installing.html">Pandoc</a>:</p>
              <pre style="background:#fff;padding:8px;border-radius:4px;">winget install --id JohnMacFarlane.Pandoc</pre>
            </div>"#
            }
            _ => "",
        };

        let full_html = build_html_document(&format!("{}{}", install_guide, body_html), theme);
        atomic_write::atomic_write(&html_path, &full_html)?;

        Ok(format!(
            "{} (Pandoc not found �?exported HTML with installation guide instead)",
            html_path_str
        ))
    }
}

fn export_pdf(
    content: &str,
    out_path: &str,
    theme: &str,
    opts: &HashMap<String, String>,
) -> AppResult<String> {
    let full_html = if let Some(html) = opts.get("html_document") {
        if !html.trim().is_empty() {
            html.clone()
        } else {
            let render_opts = render_opts_from_map(opts);
            let body_html = markdown::render_html(&preprocess_for_export(content), &render_opts)?;
            build_html_document(&body_html, theme)
        }
    } else {
        let render_opts = render_opts_from_map(opts);
        let body_html = markdown::render_html(&preprocess_for_export(content), &render_opts)?;
        build_html_document(&body_html, theme)
    };

    let out_path = Path::new(out_path);
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }

    // Try wkhtmltopdf first for true PDF generation (P3-1)
    if has_wkhtmltopdf() {
        let html_path = out_path.with_extension("temp.html");
        let html_path_str = html_path.to_string_lossy().to_string();
        atomic_write::atomic_write(&html_path, &full_html)?;

        let pdf_path_str = out_path.to_string_lossy().to_string();

        let output = Command::new("wkhtmltopdf")
            .arg("--enable-local-file-access")
            .arg("--print-media-type")
            .arg("--no-stop-slow-scripts")
            .arg(&html_path_str)
            .arg(&pdf_path_str)
            .output()
            .map_err(|e| AppError::Export(format!("Failed to run wkhtmltopdf: {}", e)))?;

        let _ = std::fs::remove_file(&html_path);

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Export(format!("wkhtmltopdf error: {}", stderr)));
        }

        tracing::info!(target: "export", "PDF generated via wkhtmltopdf: {}", pdf_path_str);
        return Ok(pdf_path_str);
    }

    // Next try headless Edge / Chrome (built-in on Windows/macOS/Linux)
    if let Some(browser_exe) = find_headless_browser() {
        let temp_dir = tempfile::tempdir()
            .map_err(|e| AppError::Export(format!("Failed to create temp dir: {}", e)))?;
        let temp_html_path = temp_dir.path().join("export.html");
        atomic_write::atomic_write(&temp_html_path, &full_html)?;

        let profile_dir = temp_dir.path().join("chrome_profile");
        let pdf_arg = format!("--print-to-pdf={}", out_path.to_string_lossy());
        let profile_arg = format!("--user-data-dir={}", profile_dir.to_string_lossy());

        let output = Command::new(&browser_exe)
            .arg("--headless")
            .arg("--disable-gpu")
            .arg("--no-pdf-header-footer")
            .arg(&profile_arg)
            .arg(&pdf_arg)
            .arg(temp_html_path.to_string_lossy().as_ref())
            .output()
            .map_err(|e| AppError::Export(format!("Failed to launch headless browser ({:?}): {}", browser_exe, e)))?;

        let _ = std::fs::remove_file(&temp_html_path);

        if !output.status.success() && !out_path.exists() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Export(format!("Headless browser PDF export error: {}", stderr)));
        }

        if out_path.exists() {
            let pdf_path_str = out_path.to_string_lossy().to_string();
            tracing::info!(target: "export", "PDF generated via headless browser: {}", pdf_path_str);
            return Ok(pdf_path_str);
        }
    }

    // Fallback: export as HTML for browser-based print
    let html_path = out_path.with_extension("html");
    let html_path_str = html_path.to_string_lossy().to_string();
    atomic_write::atomic_write(&html_path, &full_html)?;

    tracing::info!(target: "export", "No PDF engine found - exported HTML for browser print: {}", html_path_str);
    Ok(format!(
        "{} (No PDF engine found. Exported HTML instead.)",
        html_path_str
    ))
}

fn build_html_document(body_html: &str, theme: &str) -> String {
    let theme_class = if theme == "dark" {
        "export-theme-dark"
    } else {
        "export-theme-light"
    };
    // Phase 5.1: KaTeX offline bundling �?KaTeX CSS and JS are embedded
    // at compile time via include_str!(), eliminating CDN dependencies.
    // This ensures exported HTML works fully offline / air-gapped.
    //
    // comrak produces placeholder spans with raw LaTeX
    // (e.g. <span class="katex-inline" data-math-style="inline">E=mc^2</span>).
    // The inline script converts these to fully rendered KaTeX HTML in the
    // browser, solving the "data-math-style placeholder" problem.
    //
    // KaTeX v0.16.11 sourced from npm, bundled at: src-tauri/resources/katex/
    let katex_css = include_str!("../../resources/katex/katex.min.css");
    let katex_js = include_str!("../../resources/katex/katex.min.js");
    let markdown_css = include_str!("../../../packages/theme/src/markdown-export.css");
    // Sprint 4.2: Single source of truth �?same print.css as apps/desktop (via @nexus-note/theme)
    let print_css = include_str!("../../../packages/theme/src/print.css");

    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Exported Document</title>
<!-- KaTeX CSS (offline bundled, Phase 5.1) -->
<style>{}</style>
<!-- VS Code-aligned markdown export styles -->
<style>{}</style>
<style>{}</style>
</head>
<body class="export-body {}">
{}
<!-- KaTeX JS (offline bundled, Phase 5.1) �?synchronous for PDF wkhtmltopdf compatibility -->
<script>{}</script>
  <script>
    document.addEventListener("DOMContentLoaded", function() {{
      // Phase 5: KaTeX post-processing for comrak math placeholders.
      // comrak outputs spans like:
      //   <span class="katex-inline" data-math-style="inline">E=mc^2</span>
      //   <span class="katex-display" data-math-style="display">\int_0^\infty</span>
      // This script renders the raw LaTeX text content into KaTeX HTML in-place.
      var mathSpans = document.querySelectorAll('[data-math-style]');
      mathSpans.forEach(function(span) {{
        try {{
          var displayMode = span.getAttribute('data-math-style') === 'display';
          var latex = span.textContent || '';
          if (!latex.trim()) return;
          katex.render(latex, span, {{
            displayMode: displayMode,
            throwOnError: false,
            output: 'html'
          }});
        }} catch (e) {{
          // Keep raw LaTeX visible on render error
          console.warn('KaTeX render error:', e.message);
        }}
      }});
    }});
  </script>
</body>
</html>"#,
        katex_css, markdown_css, print_css, theme_class, body_html, katex_js
    )
}

fn export_html(
    content: &str,
    out_path: &str,
    theme: &str,
    opts: &HashMap<String, String>,
) -> AppResult<String> {
    let path = Path::new(out_path);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }
    if let Some(html) = opts.get("html_document") {
        if !html.trim().is_empty() {
            atomic_write::atomic_write(path, html)?;
            return Ok(out_path.to_string());
        }
    }
    let render_opts = render_opts_from_map(opts);
    let body_html = markdown::render_html(&preprocess_for_export(content), &render_opts)?;
    let full_html = build_html_document(&body_html, theme);

    atomic_write::atomic_write(path, &full_html)?;

    Ok(out_path.to_string())
}

// ── Tests ──────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::markdown::RenderOpts;

    /// Verify that the export-math.md golden fixture produces HTML with KaTeX assets.
    /// Sprint 3.1: Reads the golden fixture file to ensure the export pipeline
    /// works end-to-end with realistic math content (inline + display math).
    #[test]
    fn export_golden_fixture_math_contains_katex_assets() {
        let md = include_str!("../../../tests/golden/export-math.md");
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();
        let full_html = build_html_document(&body_html, "light");

        // Verify KaTeX CSS is embedded (the CSS contains KaTeX font-face declarations)
        assert!(
            full_html.contains("KaTeX_Main"),
            "Export HTML must contain embedded KaTeX CSS"
        );
        // Verify the body contains katex class spans from comrak
        assert!(
            body_html.contains("katex-inline") || body_html.contains("katex-display"),
            "Export body must contain katex class spans for math content"
        );
        // Verify the client-side render script is present
        assert!(
            full_html.contains("katex.render"),
            "Export HTML must call katex.render()"
        );
        // Verify footnotes with math are handled correctly
        assert!(
            body_html.contains("footnotes"),
            "Export body must contain footnotes section"
        );
    }

    /// Verify that the exported HTML document contains KaTeX CSS and JS.
    /// Sprint 3.1: Export golden tests �?ensuring exported HTML can render math.
    #[test]
    fn export_html_contains_katex_assets() {
        let md = r#"# Math Test

Inline: $E = mc^2$

Display:
$$
\int_0^\infty e^{-x^2} dx
$$"#;

        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();
        let full_html = build_html_document(&body_html, "light");

        // Verify KaTeX CSS is embedded (CSS contains KaTeX font-face declarations)
        assert!(
            full_html.contains("KaTeX_Main"),
            "Export HTML must contain embedded KaTeX CSS"
        );
        // Verify KaTeX JS is embedded (UMD wrapper assigns global katex export)
        assert!(
            full_html.contains("exports.katex") || full_html.contains("e.katex"),
            "Export HTML must contain embedded KaTeX JS"
        );
        // Verify the body contains math content with katex class
        assert!(
            body_html.contains("katex-inline") || body_html.contains("katex-display"),
            "Export HTML body must contain katex class spans"
        );
        // Verify the DOMContentLoaded script for post-processing
        assert!(
            full_html.contains("DOMContentLoaded"),
            "Export HTML must contain KaTeX post-processing script"
        );
        // Verify the script renders math spans
        assert!(
            full_html.contains("katex.render"),
            "Export HTML must call katex.render()"
        );
    }

    /// Verify that the exported HTML document includes basic document structure.
    #[test]
    fn export_html_has_document_structure() {
        let md = "# Hello\n\nWorld";
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();
        let full_html = build_html_document(&body_html, "light");

        assert!(
            full_html.contains("<!DOCTYPE html>"),
            "Export must start with DOCTYPE"
        );
        assert!(full_html.contains("<html"), "Export must have html tag");
        assert!(full_html.contains("<head>"), "Export must have head");
        assert!(
            full_html.contains("<body class=\"export-body"),
            "Export must have body"
        );
        assert!(full_html.contains("</html>"), "Export must close html tag");
        assert!(
            full_html.contains("export-theme-light"),
            "Export must default to light theme class"
        );
    }

    #[test]
    fn export_html_dark_theme_class() {
        let md = "# Hello";
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();
        let full_html = build_html_document(&body_html, "dark");
        assert!(
            full_html.contains("export-theme-dark"),
            "Export must support dark theme class"
        );
    }

    /// Verify that footnote export produces footnotes section.
    #[test]
    fn export_html_contains_print_stylesheet() {
        let md = "# Hello\n\nWorld";
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();
        let full_html = build_html_document(&body_html, "light");

        // Verify @media print block with page setup
        assert!(
            full_html.contains("@media print"),
            "Export HTML must contain @media print block"
        );
        assert!(
            full_html.contains("size: A4"),
            "Export HTML must specify A4 paper size"
        );
        assert!(
            full_html.contains("page-break-inside: avoid"),
            "Export HTML must have page break avoidance"
        );
        assert!(
            full_html.contains("text-spacing-trim"),
            "Export HTML must embed packages/theme print.css"
        );
        // Verify interactive elements are hidden in print
        assert!(
            full_html.contains("display: none !important"),
            "Export HTML must hide interactive elements in print"
        );
    }

    /// Verify that footnote export produces footnotes section.
    #[test]
    fn export_html_footnotes_rendered() {
        let md = "Text with footnote[^1].\n\n[^1]: The footnote content.\n";
        let opts = RenderOpts {
            gfm: true,
            math: true,
            sanitize: true,
        };
        let body_html = markdown::render_html(md, &opts).unwrap();

        // Footnotes should produce proper HTML structure
        assert!(
            body_html.contains("footnotes"),
            "Export body must contain footnotes section"
        );
        assert!(
            body_html.contains("fnref"),
            "Export body must contain footnote references"
        );
        assert!(
            body_html.contains("data-footnotes"),
            "Export body must have data-footnotes attribute"
        );
    }

    #[test]
    fn test_find_headless_browser_on_windows() {
        let browser = super::find_headless_browser();
        if cfg!(target_os = "windows") {
            assert!(browser.is_some(), "Expected to find msedge or chrome on Windows");
        }
    }

    #[test]
    fn test_export_pdf_generation() {
        if super::find_headless_browser().is_none() {
            return;
        }
        let temp_dir = tempfile::tempdir().unwrap();
        let pdf_path = temp_dir.path().join("test_export.pdf");
        let html = "<h1>Test PDF Export</h1><p>NexusNote automated test.</p>";
        let mut opts = std::collections::HashMap::new();
        opts.insert("html_document".to_string(), format!("<!DOCTYPE html><html><body>{}</body></html>", html));
        let res = super::export_pdf(html, pdf_path.to_str().unwrap(), "light", &opts);
        assert!(res.is_ok(), "PDF export failed: {:?}", res.err());
        assert!(pdf_path.exists(), "Exported PDF must exist on disk");
        assert!(std::fs::metadata(&pdf_path).unwrap().len() > 1000, "PDF must not be empty");
    }
}
