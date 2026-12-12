use std::path::{Path, PathBuf};

use image::GenericImageView;
use pdfium_render::prelude::*;
use tauri::AppHandle;
use tauri::Manager;

use crate::error::{AppError, AppResult};

use super::cache::{ensure_parent, pdf_page_cache_path};

/// Collect PDFium shared-library paths to try, in priority order.
fn pdfium_library_candidates(app: &AppHandle) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(resource_dir) = app.path().resource_dir() {
        push_pdfium_search_roots(&mut candidates, &resource_dir);
    }
    if let Ok(exe_dir) = app.path().executable_dir() {
        push_pdfium_search_roots(&mut candidates, &exe_dir);
        candidates.extend(scan_pdfium_sidecars(&exe_dir));
    }

    // Dev / CI: src-tauri/binaries layout (resources + externalBin staging).
    if let Ok(cwd) = std::env::current_dir() {
        push_pdfium_search_roots(&mut candidates, &cwd);
        push_pdfium_search_roots(&mut candidates, &cwd.join("src-tauri"));
        push_pdfium_search_roots(&mut candidates, &cwd.join("src-tauri").join("binaries"));
        push_pdfium_search_roots(&mut candidates, &cwd.join("binaries"));
    }

    candidates
}

fn push_pdfium_search_roots(out: &mut Vec<PathBuf>, base: &Path) {
    if !base.as_os_str().is_empty() {
        out.push(base.to_path_buf());
    }
    let lib_name = Pdfium::pdfium_platform_library_name_at_path(base);
    out.push(base.join(&lib_name));
    out.push(base.join("bin").join(&lib_name));
    out.push(base.join("binaries").join(&lib_name));
    out.push(base.join("binaries").join("bin").join(&lib_name));
}

/// Tauri `externalBin` sidecars are named `pdfium-{target-triple}.{dll,so,dylib}` beside the exe.
fn scan_pdfium_sidecars(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return found;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let lower = name.to_lowercase();
        if lower.starts_with("pdfium")
            && (lower.ends_with(".dll") || lower.ends_with(".so") || lower.ends_with(".dylib"))
        {
            found.push(path);
        }
    }
    found
}

fn bind_pdfium(app: &AppHandle) -> AppResult<Pdfium> {
    let mut tried: Vec<String> = Vec::new();
    for lib_path in pdfium_library_candidates(app) {
        if !lib_path.exists() {
            continue;
        }
        let path_label = lib_path.to_string_lossy().into_owned();
        if tried.contains(&path_label) {
            continue;
        }
        tried.push(path_label.clone());
        if let Ok(bindings) = Pdfium::bind_to_library(&lib_path) {
            tracing::info!(target: "pdf", "PDFium loaded from {}", path_label);
            return Ok(Pdfium::new(bindings));
        }
    }

    Pdfium::bind_to_system_library()
        .map(Pdfium::new)
        .map_err(|e| {
            let tried_list = if tried.is_empty() {
                "none".to_string()
            } else {
                tried.join(", ")
            };
            AppError::io(format!("pdfium bind: {e} (tried: {tried_list})"))
        })
}

/// Render a PDF page to a cached WebP image using PDFium.
pub fn render_pdf_page(
    app: &AppHandle,
    path: &Path,
    cache_root: &Path,
    file_hash: &str,
    page_index: u32,
    dpi: u32,
    target_width: Option<u32>,
) -> AppResult<(PathBuf, u32, u32)> {
    let out_path = pdf_page_cache_path(cache_root, file_hash, page_index, dpi);
    if out_path.exists() {
        if let Ok(img) = image::open(&out_path) {
            let (w, h) = img.dimensions();
            return Ok((out_path, w, h));
        }
    }

    ensure_parent(&out_path)?;

    let pdfium = bind_pdfium(app)?;
    let document = pdfium
        .load_pdf_from_file(path, None)
        .map_err(|e| AppError::io(format!("pdfium load: {e}")))?;

    let page_count = document.pages().len() as u32;
    if page_index >= page_count {
        return Err(AppError::io(format!(
            "page index {page_index} out of range (count {page_count})"
        )));
    }

    let page = document
        .pages()
        .get(page_index as u16)
        .map_err(|e| AppError::io(format!("pdfium page: {e}")))?;

    let mut render_config = PdfRenderConfig::new();
    if let Some(tw) = target_width {
        render_config = render_config.set_target_width(tw as i32);
    } else {
        render_config = render_config
            .set_target_width((page.width().value * dpi as f32 / 72.0) as i32);
    }
    render_config = render_config.rotate_if_landscape(PdfPageRenderRotation::None, true);

    let bitmap = page
        .render_with_config(&render_config)
        .map_err(|e| AppError::io(format!("pdfium render: {e}")))?;

    let image = bitmap.as_image();
    let (width, height) = image.dimensions();
    image
        .save_with_format(&out_path, image::ImageFormat::WebP)
        .map_err(|e| AppError::io(format!("webp save: {e}")))?;

    Ok((out_path, width, height))
}

/// Lightweight PDF metadata for open — page count only (PDFium), no lopdf bookmark parse.
pub fn quick_pdf_meta(app: &AppHandle, path: &Path) -> AppResult<super::kinds::DocumentMeta> {
    use super::kinds::DocumentMeta;

    let pdfium = bind_pdfium(app)?;
    let document = pdfium
        .load_pdf_from_file(path, None)
        .map_err(|e| AppError::io(format!("pdfium load: {e}")))?;
    let page_count = document.pages().len() as u32;

    Ok(DocumentMeta {
        mime: Some("application/pdf".into()),
        encoding: None,
        page_count: Some(page_count),
        width: None,
        height: None,
        bookmarks: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn scan_pdfium_sidecars_finds_triplet_named_dll() {
        let dir = tempfile::tempdir().unwrap();
        let dll = dir.path().join("pdfium-x86_64-pc-windows-msvc.dll");
        std::fs::write(&dll, b"").unwrap();
        std::fs::write(dir.path().join("other.dll"), b"").unwrap();
        let found = scan_pdfium_sidecars(dir.path());
        assert_eq!(found.len(), 1);
        assert!(found[0].ends_with("pdfium-x86_64-pc-windows-msvc.dll"));
    }

    #[test]
    fn render_smoke_pdf_page_writes_cache_when_pdfium_available() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let lib = manifest_dir.join("binaries/pdfium-x86_64-pc-windows-msvc.dll");
        if !lib.exists() {
            eprintln!("skip: pdfium dll missing at {}", lib.display());
            return;
        }
        let pdf = manifest_dir.join("../tests/tests/fixtures/smoke.pdf");
        if !pdf.exists() {
            eprintln!("skip: smoke.pdf missing at {}", pdf.display());
            return;
        }

        let tmp = tempfile::tempdir().unwrap();
        let cache_root = tmp.path().join("cache");
        // Minimal AppHandle-free path: call bind + render inline
        let bindings = Pdfium::bind_to_library(&lib).expect("pdfium bind");
        let pdfium = Pdfium::new(bindings);
        let document = pdfium
            .load_pdf_from_file(&pdf, None)
            .expect("pdfium load");
        let page = document.pages().get(0).expect("page 0");
        let render_config = PdfRenderConfig::new().set_target_width(800);
        let bitmap = page
            .render_with_config(&render_config)
            .expect("pdfium render");
        let image = bitmap.as_image();
        let out_path = cache_root.join("pdf/hash/page-0-150.webp");
        ensure_parent(&out_path).unwrap();
        image
            .save_with_format(&out_path, image::ImageFormat::WebP)
            .expect("webp save");
        assert!(out_path.exists());
    }
}
