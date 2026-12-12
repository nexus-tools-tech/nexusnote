use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};

use image::imageops::FilterType;
use image::GenericImageView;

use crate::error::{AppError, AppResult};

use super::kinds::DocumentMeta;

fn path_label(path: &Path) -> &str {
    path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("(unknown)")
}

fn read_exif_orientation(path: &Path) -> Option<u16> {
    let file = File::open(path).ok()?;
    let mut bufreader = BufReader::new(file);
    let exif = exif::Reader::new().read_from_container(&mut bufreader).ok()?;
    exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?
        .value
        .get_uint(0)
        .map(|v| v as u16)
}

pub fn load_image_meta(path: &Path) -> AppResult<DocumentMeta> {
    let reader = image::io::Reader::open(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "load_image_meta: open failed file={} err={e}",
            path_label(path)
        );
        AppError::io(e.to_string())
    })?;
    let format_mime = reader.format().map(|f| match f {
        image::ImageFormat::Png => "image/png",
        image::ImageFormat::Jpeg => "image/jpeg",
        image::ImageFormat::Gif => "image/gif",
        image::ImageFormat::WebP => "image/webp",
        image::ImageFormat::Bmp => "image/bmp",
        image::ImageFormat::Ico => "image/x-icon",
        _ => "image/unknown",
    });
    let img = reader
        .decode()
        .map_err(|e| {
            tracing::warn!(
                target: "documents",
                "load_image_meta: decode failed file={} err={e}",
                path_label(path)
            );
            AppError::io(format!("image decode: {e}"))
        })?;
    let (mut width, mut height) = img.dimensions();
    if let Some(orientation) = read_exif_orientation(path) {
        if orientation >= 5 && orientation <= 8 {
            std::mem::swap(&mut width, &mut height);
        }
    }
    Ok(DocumentMeta {
        mime: format_mime.map(str::to_string),
        encoding: None,
        page_count: None,
        width: Some(width),
        height: Some(height),
        bookmarks: None,
    })
}

pub fn render_thumbnail(
    path: &Path,
    cache_dir: &Path,
    file_hash: &str,
    max_edge: u32,
) -> AppResult<(PathBuf, u32, u32)> {
    let out_dir = cache_dir.join("images").join(file_hash);
    std::fs::create_dir_all(&out_dir).map_err(|e| {
        tracing::warn!(target: "documents", "render_thumbnail: create cache dir failed err={e}");
        AppError::io(e.to_string())
    })?;
    let out_path = out_dir.join(format!("thumb-{max_edge}.webp"));

    if out_path.exists() {
        let img = image::open(&out_path).map_err(|e| {
            tracing::warn!(target: "documents", "render_thumbnail: open cached thumb failed err={e}");
            AppError::io(e.to_string())
        })?;
        let (w, h) = img.dimensions();
        return Ok((out_path, w, h));
    }

    let img = image::open(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "render_thumbnail: open failed file={} err={e}",
            path_label(path)
        );
        AppError::io(format!("image open: {e}"))
    })?;
    let (w, h) = img.dimensions();
    let scale = (max_edge as f32 / w.max(h) as f32).min(1.0);
    let (tw, th) = if scale < 1.0 {
        ((w as f32 * scale) as u32, (h as f32 * scale) as u32)
    } else {
        (w, h)
    };
    let thumb = img.resize(tw, th, FilterType::Lanczos3);
    thumb
        .save_with_format(&out_path, image::ImageFormat::WebP)
        .map_err(|e| {
            tracing::warn!(
                target: "documents",
                "render_thumbnail: save failed file={} err={e}",
                path_label(path)
            );
            AppError::io(format!("thumbnail save: {e}"))
        })?;
    Ok((out_path, tw, th))
}
