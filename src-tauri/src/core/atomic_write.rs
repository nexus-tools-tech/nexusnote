use std::fs;
use std::io::{BufReader, Read, Write};
use std::path::Path;

use crate::error::{AppError, AppResult};

/// Write content to a file atomically using temp file + fsync + rename.
///
/// This prevents partial writes from corrupting the target file on system crash
/// or power loss. The sequence is:
/// 1. Create a temporary file in the same directory as the target
/// 2. Write all content to the temp file
/// 3. fsync the temp file to disk
/// 4. Atomically rename the temp file to the target path
pub fn atomic_write(path: &Path, content: &str) -> AppResult<()> {
    let dir = path
        .parent()
        .ok_or_else(|| AppError::io("no parent directory"))?;

    if !dir.exists() {
        fs::create_dir_all(dir)?;
    }

    // Create temp file in the same directory (ensures same filesystem for atomic rename)
    let mut tmp = match tempfile::NamedTempFile::new_in(dir) {
        Ok(t) => t,
        Err(e) => {
            tracing::warn!(
                target: "fs",
                "NamedTempFile::new_in failed ({:?}), writing directly to path {:?}",
                e,
                path
            );
            fs::write(path, content.as_bytes())?;
            return Ok(());
        }
    };

    // Write all content
    tmp.write_all(content.as_bytes())?;

    // fsync to ensure data is on disk before rename
    let _ = tmp.as_file().sync_all();

    // Atomic rename (persist = rename on same filesystem)
    if let Err(e) = tmp.persist(path) {
        tracing::warn!(
            target: "fs",
            "atomic persist failed ({:?}), falling back to direct fs write for {:?}",
            e,
            path
        );
        fs::write(path, content.as_bytes())?;
    }

    Ok(())
}

/// Read file content as string with hash and mtime metadata.
pub fn read_file_with_meta(path: &Path) -> AppResult<(String, String, u64)> {
    match fs::read_to_string(path) {
        Ok(content) => {
            let len = content.len();
            tracing::trace!(target: "fs", "File read succeeded: path={:?}, len={} bytes", path, len);
            let hash = compute_hash(&content);
            let mtime = match fs::metadata(path) {
                Ok(meta) => meta
                    .modified()
                    .map(|t| {
                        t.duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs()
                    })
                    .unwrap_or(0),
                Err(e) => {
                    tracing::warn!(target: "fs", "Failed to read file metadata: path={:?}, error={:?}", path, e);
                    0
                }
            };
            tracing::trace!(target: "fs", "File metadata: path={:?}, hash={}, mtime={}", path, hash, mtime);
            Ok((content, hash, mtime))
        }
        Err(e) => {
            if e.kind() == std::io::ErrorKind::InvalidData {
                if let Ok(bytes) = fs::read(path) {
                    let (content, _) = crate::core::documents::text::decode_bytes(&bytes);
                    let hash = compute_hash(&content);
                    let mtime = match fs::metadata(path) {
                        Ok(meta) => meta
                            .modified()
                            .map(|t| {
                                t.duration_since(std::time::UNIX_EPOCH)
                                    .unwrap_or_default()
                                    .as_secs()
                            })
                            .unwrap_or(0),
                        Err(_) => 0,
                    };
                    return Ok((content, hash, mtime));
                }
            }
            tracing::error!(
                target: "fs",
                "Failed to read file: path={:?}, error={:?}, kind={:?}",
                path, e, e.kind()
            );
            Err(AppError::io(format!(
                "failed to read file {:?}: {} (kind: {:?})",
                path,
                e,
                e.kind()
            )))
        }
    }
}

/// Compute xxhash64 of content, returned as hex string.
pub fn compute_hash(content: &str) -> String {
    let hash = xxhash_rust::xxh64::xxh64(content.as_bytes(), 0);
    format!("{:016x}", hash)
}

/// Read file content with streaming hash computation.
///
/// For large files (>2MB threshold), this method computes the content hash
/// while streaming the file, avoiding the double-allocation of first loading
/// the entire file into a String, then hashing the String. Peak memory is
/// reduced to ~one buffer size + final String allocation.
///
/// For small files, delegates to `read_file_with_meta` for simplicity.
pub const LARGE_FILE_THRESHOLD: u64 = 2 * 1024 * 1024; // 2MB

pub fn read_file_with_meta_streaming(path: &Path) -> AppResult<(String, String, u64)> {
    let file = fs::File::open(path)?;
    let file_size = file.metadata()?.len();

    // Small files: use the simpler read_to_string path
    if file_size < LARGE_FILE_THRESHOLD {
        return read_file_with_meta(path);
    }

    tracing::debug!(
        target: "fs",
        "Streaming read of large file (streaming hash): path={:?}, size={} bytes",
        path, file_size
    );

    // For large files, use BufReader + streaming hash to reduce peak memory
    let mut reader = BufReader::with_capacity(64 * 1024, file); // 64KB buffer
    let mut hasher = xxhash_rust::xxh64::Xxh64::new(0);
    let mut content = String::with_capacity(file_size as usize);
    let mut buf = vec![0u8; 64 * 1024];

    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break; // EOF
        }
        hasher.update(&buf[..n]);
        // Append to string — validate UTF-8 and push
        let chunk = std::str::from_utf8(&buf[..n])
            .map_err(|e| AppError::io(format!("invalid UTF-8 in {}: {}", path.display(), e)))?;
        content.push_str(chunk);
    }

    let hash = format!("{:016x}", hasher.digest());
    let mtime = match fs::metadata(path) {
        Ok(meta) => meta
            .modified()
            .map(|t| {
                t.duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs()
            })
            .unwrap_or(0),
        Err(_) => 0,
    };

    tracing::trace!(
        target: "fs",
        "Large file streaming read complete: path={:?}, size={}, hash={}",
        path, file_size, hash
    );

    Ok((content, hash, mtime))
}

/// Trim trailing bytes so the slice is valid UTF-8 (never split a codepoint at the end).
pub fn trim_utf8_chunk_end(bytes: &[u8]) -> &[u8] {
    let mut end = bytes.len();
    while end > 0 {
        if std::str::from_utf8(&bytes[..end]).is_ok() {
            return &bytes[..end];
        }
        end -= 1;
        while end > 0 && (bytes[end] & 0xC0) == 0x80 {
            end -= 1;
        }
    }
    b""
}

/// Trim leading continuation bytes and trailing partial codepoints.
pub fn align_utf8_chunk(bytes: &[u8]) -> &[u8] {
    if bytes.is_empty() {
        return bytes;
    }
    let mut start = 0;
    while start < bytes.len() && (bytes[start] & 0xC0) == 0x80 {
        start += 1;
    }
    if start >= bytes.len() {
        return b"";
    }
    trim_utf8_chunk_end(&bytes[start..])
}

/// Back up up to 3 bytes so `offset` sits on a UTF-8 codepoint boundary.
pub fn align_read_offset(path: &Path, offset: u64) -> AppResult<u64> {
    if offset == 0 {
        return Ok(0);
    }
    let rewind = offset.min(3);
    let probe_start = offset - rewind;
    let probe = read_file_chunk(path, probe_start, rewind as usize)?;
    let mut cut = probe.len();
    while cut > 0 {
        if std::str::from_utf8(&probe[..cut]).is_ok() {
            return Ok(probe_start + cut as u64);
        }
        cut -= 1;
        while cut > 0 && (probe[cut] & 0xC0) == 0x80 {
            cut -= 1;
        }
    }
    Ok(offset)
}

/// Read a chunk of a file by byte range. Returns empty Vec for out-of-range.
/// Used by the `read_file_chunk` IPC command for progressive loading.
pub fn read_file_chunk(path: &Path, offset: u64, size: usize) -> AppResult<Vec<u8>> {
    use std::io::Seek;
    use std::io::SeekFrom;

    let mut file = fs::File::open(path)?;
    let file_len = file.metadata()?.len();

    let actual_offset = offset.min(file_len);
    let actual_size = size.min((file_len - actual_offset) as usize);

    let mut buf = vec![0u8; actual_size];
    file.seek(SeekFrom::Start(actual_offset))?;
    file.read_exact(&mut buf)?;

    Ok(buf)
}

/// Fast fingerprint for read-only binary opens (size + mtime). Avoids scanning large files on open.
pub fn quick_file_fingerprint(path: &Path) -> AppResult<String> {
    let meta = fs::metadata(path)?;
    let mtime = read_file_mtime(path)?;
    Ok(format!("q{:016x}{:016x}", meta.len(), mtime))
}

/// Compute xxhash64 of a file by streaming its contents (avoids full String allocation).
/// Returns the hash as a hex string, or an error if the file cannot be read.
pub fn compute_file_hash(path: &Path) -> AppResult<String> {
    use std::io::Read;
    let mut file = fs::File::open(path)?;
    let mut hasher = xxhash_rust::xxh64::Xxh64::new(0);
    let mut buf = [0u8; 8192];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:016x}", hasher.digest()))
}

/// Read a file's mtime (modification time as unix seconds) without reading content.
pub fn read_file_mtime(path: &Path) -> AppResult<u64> {
    let meta = fs::metadata(path)?;
    Ok(meta
        .modified()
        .map(|t| {
            t.duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
        })
        .unwrap_or(0))
}

/// Read fast file metadata: (file_size_bytes, mtime_epoch_millis).
pub fn read_file_meta_fast(path: &Path) -> AppResult<(u64, u64)> {
    let meta = fs::metadata(path)?;
    let size = meta.len();
    let mtime_ms = meta
        .modified()
        .map(|t| {
            t.duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64
        })
        .unwrap_or(0);
    Ok((size, mtime_ms))
}

/// Read bytes from disk with retry on transient Windows sharing/lock errors.
pub fn read_bytes_with_retry(path: &Path) -> AppResult<Vec<u8>> {
    let mut attempts = 0;
    loop {
        match fs::read(path) {
            Ok(bytes) => return Ok(bytes),
            Err(_e) if attempts < 2 => {
                attempts += 1;
                std::thread::sleep(std::time::Duration::from_millis(attempts * 60));
            }
            Err(e) => return Err(AppError::io(format!("failed to read file {:?}: {}", path, e))),
        }
    }
}

/// Compute document watch hash with parity to open_document logic.
/// For binary files, uses quick_file_fingerprint.
/// For large text (>= TEXT_CHUNK_OPEN_THRESHOLD), uses streaming compute_file_hash.
/// For normal text, reads bytes (with retry), decodes encoding, and computes xxhash64 of content string.
pub fn compute_document_watch_hash(path: &Path) -> AppResult<String> {
    use crate::core::documents::{
        detector::detect_kind,
        kinds::{DocumentKind, TextSubtype},
    };

    let kind = detect_kind(path).unwrap_or(DocumentKind::Text {
        subtype: TextSubtype::Markdown,
        language: None,
    });

    match kind {
        DocumentKind::Binary { .. } => quick_file_fingerprint(path),
        DocumentKind::Text { .. } => {
            let meta = fs::metadata(path)?;
            let size = meta.len();
            if size >= crate::core::documents::text::TEXT_CHUNK_OPEN_THRESHOLD {
                compute_file_hash(path)
            } else {
                let bytes = read_bytes_with_retry(path)?;
                let (content, _) = crate::core::documents::text::decode_bytes(&bytes);
                Ok(compute_hash(&content))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_atomic_write_and_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        let content = "# Hello\n\nWorld\n";

        atomic_write(&path, content).unwrap();
        let (read_back, hash, _mtime) = read_file_with_meta(&path).unwrap();

        assert_eq!(read_back, content);
        assert!(!hash.is_empty());
        assert!(fs::metadata(&path).is_ok());
    }

    #[test]
    fn test_atomic_write_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");

        atomic_write(&path, "original").unwrap();
        atomic_write(&path, "updated").unwrap();

        let (content, _, _) = read_file_with_meta(&path).unwrap();
        assert_eq!(content, "updated");
    }

    #[test]
    fn test_compute_hash_different() {
        let h1 = compute_hash("hello");
        let h2 = compute_hash("world");
        assert_ne!(h1, h2);
    }

    #[test]
    fn test_align_utf8_chunk_mid_codepoint() {
        // "中" = E4 B8 AD — chunk starting at continuation byte
        let bytes = [0xB8, 0xAD, b'h', b'i'];
        assert_eq!(align_utf8_chunk(&bytes), b"hi");
    }

    #[test]
    fn test_align_read_offset_on_boundary() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("utf8.md");
        let content = "中文\r\nEnglish\r\n";
        fs::write(&path, content).unwrap();
        let offset = "中文\r\n".len() as u64;
        assert_eq!(align_read_offset(&path, offset).unwrap(), offset);
    }
}
