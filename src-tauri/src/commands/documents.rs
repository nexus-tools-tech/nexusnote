use std::path::Path;

use crate::core::documents::{
    cache, detector, image, pdf, pdf_render, text, DocumentOpenResult,
};
use crate::core::documents::{open_document as open_document_core, extract_document_text as extract_document_text_core};
use crate::error::{AppError, AppResult};
use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
pub struct RenderedPage {
    #[serde(rename = "cachePath")]
    pub cache_path: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ThumbnailResult {
    #[serde(rename = "cachePath")]
    pub cache_path: String,
    pub width: u32,
    pub height: u32,
}

#[tauri::command]
pub async fn detect_document_kind(
    path: String,
) -> AppResult<crate::core::documents::DocumentKind> {
    tauri::async_runtime::spawn_blocking(move || detector::detect_kind(Path::new(&path)))
        .await
        .map_err(|e| AppError::Internal(format!("detect_document_kind failed: {e}")))?
}

#[tauri::command]
pub async fn open_document(app: AppHandle, path: String) -> AppResult<DocumentOpenResult> {
    let path_for_log = path.clone();
    let started = std::time::Instant::now();
    tracing::info!(
        target: "documents",
        "IPC open_document invoked: {}",
        path_for_log
    );

    let app_for_pdf = app.clone();
    let path_for_pdf = path.clone();
    let mut result = tauri::async_runtime::spawn_blocking(move || {
        open_document_core(Path::new(&path))
    })
    .await
    .map_err(|e| AppError::Internal(format!("open_document failed: {e}")))??;

    if matches!(
        result.kind,
        crate::core::documents::DocumentKind::Binary {
            subtype: crate::core::documents::kinds::BinarySubtype::Pdf,
            ..
        }
    ) {
        let app_pdf = app_for_pdf;
        let path_pdf = path_for_pdf;
        match tauri::async_runtime::spawn_blocking(move || {
            pdf_render::quick_pdf_meta(&app_pdf, Path::new(&path_pdf))
        })
        .await
        {
            Ok(Ok(meta)) => result.meta = Some(meta),
            Ok(Err(e)) => tracing::warn!(target: "documents", "quick_pdf_meta failed: {}", e),
            Err(e) => tracing::warn!(target: "documents", "quick_pdf_meta join failed: {}", e),
        }
    }

    tracing::info!(
        target: "documents",
        "IPC open_document completed: path={}, total_size={}, loaded_bytes={}, is_large={}, elapsed_ms={}",
        path_for_log,
        result.total_size,
        result.loaded_bytes,
        result.is_large_file,
        started.elapsed().as_millis()
    );

    Ok(result)
}

#[tauri::command]
pub async fn save_document(
    app: AppHandle,
    path: String,
    content: String,
    #[allow(non_snake_case)] base_hash: String,
) -> AppResult<crate::commands::fs::SaveResult> {
    crate::commands::fs::save_file_with_events(app, path, content, base_hash, None).await
}

#[tauri::command]
pub async fn read_document_chunk(
    path: String,
    #[allow(non_snake_case)] byte_offset: u64,
    #[allow(non_snake_case)] max_bytes: usize,
) -> AppResult<crate::commands::fs::FileChunkText> {
    tauri::async_runtime::spawn_blocking(move || {
        let (content, bytes_read) =
            text::read_text_chunk(Path::new(&path), byte_offset, max_bytes)?;
        Ok(crate::commands::fs::FileChunkText {
            content,
            bytes_read,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("read_document_chunk failed: {e}")))?
}

#[tauri::command]
pub async fn render_pdf_page(
    app: AppHandle,
    path: String,
    page: u32,
    dpi: u32,
    width: Option<u32>,
) -> AppResult<RenderedPage> {
    let path_for_log = path.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::io(e.to_string()))?;
        let cache_root = cache::document_cache_root(&app_data);
        let file_hash = crate::core::atomic_write::compute_file_hash(Path::new(&path))?;
        let (cache_path, w, h) = pdf_render::render_pdf_page(
            &app,
            Path::new(&path),
            &cache_root,
            &file_hash,
            page,
            dpi.max(72).min(300),
            width,
        )?;
        Ok(RenderedPage {
            cache_path: cache_path.to_string_lossy().into_owned(),
            width: w,
            height: h,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("render_pdf_page failed: {e}")))?;

    match result {
        Ok(rendered) => {
            tracing::info!(
                target: "pdf",
                "render_pdf_page ok: path={}, page={}, {}x{}",
                path_for_log,
                page,
                rendered.width,
                rendered.height
            );
            Ok(rendered)
        }
        Err(e) => {
            tracing::error!(
                target: "pdf",
                "render_pdf_page error: path={}, page={}, err={}",
                path_for_log,
                page,
                e
            );
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn get_image_info(path: String) -> AppResult<crate::core::documents::kinds::DocumentMeta> {
    tauri::async_runtime::spawn_blocking(move || image::load_image_meta(Path::new(&path)))
        .await
        .map_err(|e| AppError::Internal(format!("get_image_info failed: {e}")))?
}

#[tauri::command]
pub async fn get_image_thumbnail(
    app: AppHandle,
    path: String,
    #[allow(non_snake_case)] max_edge: u32,
) -> AppResult<ThumbnailResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::io(e.to_string()))?;
        let cache_root = cache::document_cache_root(&app_data);
        let file_hash = crate::core::atomic_write::compute_file_hash(Path::new(&path))?;
        let (cache_path, width, height) = image::render_thumbnail(
            Path::new(&path),
            &cache_root,
            &file_hash,
            max_edge.max(64).min(4096),
        )?;
        Ok(ThumbnailResult {
            cache_path: cache_path.to_string_lossy().into_owned(),
            width,
            height,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("get_image_thumbnail failed: {e}")))?
}

#[tauri::command]
pub async fn extract_pdf_text(path: String, page: Option<u32>) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        match page {
            Some(pn) => pdf::extract_pdf_page_text(p, pn),
            None => pdf::extract_pdf_text(p),
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("extract_pdf_text failed: {e}")))?
}

#[tauri::command]
pub async fn extract_document_text(path: String) -> AppResult<String> {
    tauri::async_runtime::spawn_blocking(move || extract_document_text_core(Path::new(&path)))
        .await
        .map_err(|e| AppError::Internal(format!("extract_document_text failed: {e}")))?
}
