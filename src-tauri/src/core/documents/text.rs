use std::path::Path;

use crate::core::atomic_write;
use crate::error::{AppError, AppResult};

pub const VERY_LARGE_FILE_THRESHOLD: u64 = 10 * 1024 * 1024;
pub const FIRST_CHUNK_SIZE: usize = 100 * 1024;
/// Text files at or above this size open with first-chunk-only + progressive load.
pub const TEXT_CHUNK_OPEN_THRESHOLD: u64 = VERY_LARGE_FILE_THRESHOLD;

pub struct TextOpenResult {
    pub content: String,
    pub hash: String,
    pub mtime: u64,
    pub total_size: u64,
    pub is_large_file: bool,
    pub loaded_bytes: usize,
    pub encoding: String,
}

pub fn decode_bytes(bytes: &[u8]) -> (String, String) {
    if let Some((enc, bom_len)) = encoding_rs::Encoding::for_bom(bytes) {
        let (decoded, _, _) = enc.decode(&bytes[bom_len..]);
        return (decoded.into_owned(), enc.name().to_string());
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return (s.to_string(), "UTF-8".into());
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    let enc = detector.guess(None, true);
    let (decoded, _, _) = encoding_rs::Encoding::for_label(enc.name().as_bytes())
        .unwrap_or(encoding_rs::UTF_8)
        .decode(bytes);
    (decoded.into_owned(), enc.name().to_string())
}

/// Open a large text file: stream hash + read only the first chunk.
fn open_text_large(path: &Path, file_size: u64) -> AppResult<TextOpenResult> {
    let hash = atomic_write::compute_file_hash(path)?;
    let mtime = atomic_write::read_file_mtime(path)?;
    let chunk_bytes = atomic_write::read_file_chunk(path, 0, FIRST_CHUNK_SIZE)?;
    let (content, encoding) = decode_bytes(&chunk_bytes);
    let loaded_bytes = chunk_bytes.len();

    tracing::info!(
        target: "documents",
        "Opened large text file (chunked): path={:?}, total={} bytes, loaded={} bytes, encoding={}",
        path,
        file_size,
        loaded_bytes,
        encoding
    );

    Ok(TextOpenResult {
        content,
        hash,
        mtime,
        total_size: file_size,
        is_large_file: true,
        loaded_bytes,
        encoding,
    })
}

pub fn open_text(path: &Path) -> AppResult<TextOpenResult> {
    let metadata = std::fs::metadata(path).map_err(|e| AppError::io(e.to_string()))?;
    let file_size = metadata.len();

    if file_size >= TEXT_CHUNK_OPEN_THRESHOLD {
        return open_text_large(path, file_size);
    }

    let bytes = std::fs::read(path).map_err(|e| AppError::io(e.to_string()))?;
    let (content, encoding) = decode_bytes(&bytes);
    let hash = atomic_write::compute_hash(&content);
    let mtime = atomic_write::read_file_mtime(path)?;

    tracing::info!(
        target: "documents",
        "Opened text file (full): path={:?}, total={} bytes, chars={}, encoding={}",
        path,
        file_size,
        content.len(),
        encoding
    );

    Ok(TextOpenResult {
        loaded_bytes: content.len(),
        content,
        hash,
        mtime,
        total_size: file_size,
        is_large_file: false,
        encoding,
    })
}

pub fn read_text_chunk(path: &Path, offset: u64, size: usize) -> AppResult<(String, usize)> {
    let aligned_offset = atomic_write::align_read_offset(path, offset)?;
    let chunk = atomic_write::read_file_chunk(path, aligned_offset, size)?;
    let aligned = atomic_write::align_utf8_chunk(&chunk);
    let (text, _) = decode_bytes(aligned);
    Ok((text, aligned.len()))
}

pub fn extract_plain_text(content: &str) -> String {
    content.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_text_large_reads_only_first_chunk() {
        let tmp = std::env::temp_dir().join(format!("nexusnote-large-{}.txt", std::process::id()));
        let body = "x".repeat(200 * 1024);
        std::fs::write(&tmp, body.as_bytes()).unwrap();

        let opened = open_text_large(&tmp, body.len() as u64).unwrap();
        assert!(opened.is_large_file);
        assert_eq!(opened.total_size, body.len() as u64);
        assert!(opened.loaded_bytes <= FIRST_CHUNK_SIZE);
        assert!(opened.content.len() <= FIRST_CHUNK_SIZE);
        assert!(opened.content.len() < body.len());

        let _ = std::fs::remove_file(tmp);
    }

    #[test]
    fn open_text_decodes_utf16le_with_bom() {
        let tmp = std::env::temp_dir().join(format!("nexusnote-utf16-{}.txt", std::process::id()));
        // BOM (FF FE) + "Hello" in UTF-16LE
        let bytes: Vec<u8> = vec![
            0xFF, 0xFE, b'H', 0, b'e', 0, b'l', 0, b'l', 0, b'o', 0,
        ];
        std::fs::write(&tmp, &bytes).unwrap();

        let opened = open_text(&tmp).unwrap();
        assert_eq!(opened.content, "Hello");
        assert_eq!(opened.encoding, "UTF-16LE");

        let _ = std::fs::remove_file(tmp);
    }
}
