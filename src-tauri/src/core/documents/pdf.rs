use std::path::Path;

use lopdf::{Document, Object, ObjectId};

use crate::error::{AppError, AppResult};

use super::kinds::{DocumentMeta, PdfBookmark};

fn path_label(path: &Path) -> &str {
    path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("(unknown)")
}

pub fn load_pdf_meta(path: &Path) -> AppResult<DocumentMeta> {
    let doc = Document::load(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "load_pdf_meta: load failed file={} err={e}",
            path_label(path)
        );
        AppError::io(format!("pdf load: {e}"))
    })?;
    let page_count = doc.get_pages().len() as u32;
    let bookmarks = extract_bookmarks(&doc);

    Ok(DocumentMeta {
        mime: Some("application/pdf".into()),
        encoding: None,
        page_count: Some(page_count),
        width: None,
        height: None,
        bookmarks: if bookmarks.is_empty() {
            None
        } else {
            Some(bookmarks)
        },
    })
}

fn extract_bookmarks(doc: &Document) -> Vec<PdfBookmark> {
    let mut out = Vec::new();
    if let Ok(catalog) = doc.trailer.get(b"Root") {
        if let Ok(catalog_ref) = catalog.as_reference() {
            if let Ok(outlines_obj) = doc.get_object(catalog_ref) {
                if let Ok(dict) = outlines_obj.as_dict() {
                    if let Ok(first) = dict.get(b"First") {
                        walk_outline(doc, first, 1, &mut out);
                    }
                }
            }
        }
    }
    out
}

fn walk_outline(doc: &Document, obj: &Object, level: u32, out: &mut Vec<PdfBookmark>) {
    let Ok(reference) = obj.as_reference() else {
        return;
    };
    let Ok(item) = doc.get_object(reference) else {
        return;
    };
    let Ok(dict) = item.as_dict() else {
        return;
    };

    let title = dict
        .get(b"Title")
        .ok()
        .and_then(|o| o.as_str().ok())
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .unwrap_or_else(|| "Untitled".into());

    let page = dict
        .get(b"Dest")
        .ok()
        .map(|dest| resolve_dest_page(doc, dest))
        .unwrap_or(1);

    out.push(PdfBookmark {
        title,
        page,
        level,
    });

    if let Ok(next) = dict.get(b"Next") {
        walk_outline(doc, next, level, out);
    }
    if let Ok(first_child) = dict.get(b"First") {
        walk_outline(doc, first_child, level + 1, out);
    }
}

fn resolve_dest_page(doc: &Document, dest: &Object) -> u32 {
    let resolved = match dest {
        Object::Reference(id) => doc.get_object(*id).ok(),
        other => Some(other),
    };

    let Some(dest_obj) = resolved else {
        return 1;
    };

    if let Ok(name) = dest_obj.as_name() {
        return resolve_named_dest(doc, name).unwrap_or(1);
    }

    if let Ok(arr) = dest_obj.as_array() {
        if let Some(first) = arr.first() {
            if let Ok(page_ref) = first.as_reference() {
                return page_number_from_id(doc, page_ref).unwrap_or(1);
            }
            if let Ok(page_num) = first.as_i64() {
                return (page_num.max(0) as u32) + 1;
            }
        }
    }

    1
}

fn resolve_named_dest(doc: &Document, name: &[u8]) -> Option<u32> {
    let catalog_ref = doc.trailer.get(b"Root").ok()?.as_reference().ok()?;
    let catalog = doc.get_object(catalog_ref).ok()?.as_dict().ok()?;
    let names_ref = catalog.get(b"Dests").ok()?.as_reference().ok()?;
    let names = doc.get_object(names_ref).ok()?.as_dict().ok()?;
    let names_arr_ref = names.get(b"Names").ok()?.as_reference().ok()?;
    let names_arr = doc.get_object(names_arr_ref).ok()?.as_array().ok()?;

    let mut i = 0;
    while i + 1 < names_arr.len() {
        if let Ok(n) = names_arr[i].as_name() {
            if n == name {
                return Some(resolve_dest_page(doc, &names_arr[i + 1]));
            }
        }
        i += 2;
    }
    None
}

fn page_number_from_id(doc: &Document, page_id: ObjectId) -> Option<u32> {
    for (num, id) in doc.get_pages() {
        if id == page_id {
            return Some(num);
        }
    }
    None
}

pub fn extract_pdf_text(path: &Path) -> AppResult<String> {
    let doc = Document::load(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "extract_pdf_text: load failed file={} err={e}",
            path_label(path)
        );
        AppError::io(format!("pdf load: {e}"))
    })?;
    let mut parts = Vec::new();
    for (page_num, _) in doc.get_pages() {
        if let Ok(text) = doc.extract_text(&[page_num]) {
            if !text.trim().is_empty() {
                parts.push(text);
            }
        }
    }
    Ok(parts.join("\n\n"))
}

pub fn extract_pdf_page_text(path: &Path, page: u32) -> AppResult<String> {
    let doc = Document::load(path).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "extract_pdf_page_text: load failed file={} err={e}",
            path_label(path)
        );
        AppError::io(format!("pdf load: {e}"))
    })?;
    let pages: Vec<u32> = doc.get_pages().into_keys().collect();
    let page_index = if page > 0 && (page as usize) <= pages.len() {
        pages[page as usize - 1]
    } else {
        tracing::warn!(
            target: "documents",
            "extract_pdf_page_text: page {page} out of range file={}",
            path_label(path)
        );
        return Err(AppError::io(format!("pdf page {page} out of range")));
    };
    doc.extract_text(&[page_index]).map_err(|e| {
        tracing::warn!(
            target: "documents",
            "extract_pdf_page_text: extract failed file={} page={page} err={e}",
            path_label(path)
        );
        AppError::io(format!("pdf text extract: {e}"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_pdf_text_missing_file_errors() {
        let err = extract_pdf_text(Path::new("/nonexistent/file.pdf"));
        assert!(err.is_err());
    }
}
