use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;

use crate::core::documents::extensions::{extension_from_path, is_supported_extension};
use crate::core::documents::index_extractors;
use crate::error::{AppError, AppResult};

/// Helper to convert rusqlite errors into search-scoped AppErrors.
fn search_err(e: rusqlite::Error) -> AppError {
    AppError::Search(e.to_string())
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    pub path: String,
    pub line: usize,
    pub snippet: String,
    pub score: f64,
}

pub struct SearchIndex {
    conn: Connection,
}

impl SearchIndex {
    /// Open or create a search index at the given database path.
    ///
    /// Schema:
    ///   - `docs` — FTS5 virtual table with per-paragraph rows: (path, para_index, body).
    ///     Splitting documents into paragraphs enables incremental indexing: when only a few
    ///     paragraphs change, we only DELETE+INSERT those rows instead of rebuilding the
    ///     entire document's FTS index.
    ///   - `doc_meta` — document-level metadata: content hash and paragraph count.
    ///     Used for fast skip when content hasn't changed at all.
    ///   - `para_hashes` — per-paragraph content hashes: (path, para_index, content_hash).
    ///     Used to diff individual paragraphs and only update changed ones.
    pub fn new(db_path: &Path) -> AppResult<Self> {
        let conn = Connection::open(db_path).map_err(search_err)?;

        conn.execute_batch(
            "CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
                path UNINDEXED,
                para_index UNINDEXED,
                body,
                tokenize='unicode61'
            );
            -- Track document-level content hashes to skip unchanged docs
            CREATE TABLE IF NOT EXISTS doc_meta (
                path TEXT PRIMARY KEY,
                content_hash TEXT NOT NULL,
                para_count INTEGER NOT NULL DEFAULT 0
            );
            -- Per-paragraph content hashes for incremental diff
            CREATE TABLE IF NOT EXISTS para_hashes (
                path TEXT NOT NULL,
                para_index INTEGER NOT NULL,
                content_hash TEXT NOT NULL,
                start_line INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (path, para_index)
            );",
        )
        .map_err(search_err)?;

        // Ensure start_line exists on existing databases
        let _ = conn.execute(
            "ALTER TABLE para_hashes ADD COLUMN start_line INTEGER NOT NULL DEFAULT 1",
            [],
        );

        Ok(Self { conn })
    }

    /// Rebuild the index by scanning all .md files under the given root directory.
    /// Each paragraph is inserted as a separate FTS row for incremental update support.
    pub fn rebuild(&self, root: &Path, progress: impl Fn(usize, usize)) -> AppResult<()> {
        // Clear existing index
        self.conn
            .execute("DELETE FROM docs", [])
            .map_err(search_err)?;
        self.conn
            .execute("DELETE FROM doc_meta", [])
            .map_err(search_err)?;
        self.conn
            .execute("DELETE FROM para_hashes", [])
            .map_err(search_err)?;

        let mut count = 0;

        // First pass: collect files (for progress tracking)
        // Skip hidden directories, build directories, and huge files (>5MB) to avoid indexing storms.
        let entries: Vec<_> = walkdir::WalkDir::new(root)
            .into_iter()
            .filter_entry(|e| {
                if e.file_type().is_dir() {
                    let name = e.file_name().to_string_lossy();
                    if e.depth() > 0 && name.starts_with('.') {
                        return false;
                    }
                    if name == "node_modules"
                        || name == "target"
                        || name == "dist"
                        || name == "build"
                        || name == ".next"
                    {
                        return false;
                    }
                }
                true
            })
            .filter_map(|e| e.ok())
            .filter(|e| {
                if !e.file_type().is_file() {
                    return false;
                }
                if let Ok(meta) = e.metadata() {
                    if meta.len() > 5 * 1024 * 1024 {
                        return false;
                    }
                }
                extension_from_path(e.path())
                    .map(|ext| is_supported_extension(&ext))
                    .unwrap_or(false)
            })
            .collect();
        let total = entries.len();

        // Second pass: insert files as paragraph-level rows
        for entry in entries {
            let path = entry.path();
            let content = index_extractors::extract_for_index(path).unwrap_or_default();
            let rel_path = path
                .strip_prefix(root)
                .unwrap_or(path)
                .to_string_lossy()
                .to_string();

            let paragraphs = split_paragraphs(&content);
            self.insert_paragraphs(&rel_path, &paragraphs)?;

            // Store document-level content hash for incremental upsert
            let content_hash = xxhash_rust::xxh3::xxh3_64(content.as_bytes());
            let hash_str = format!("{:016x}", content_hash);
            self.conn
                .execute(
                    "INSERT OR REPLACE INTO doc_meta (path, content_hash, para_count)
                     VALUES (?1, ?2, ?3)",
                    rusqlite::params![rel_path, hash_str, paragraphs.len() as i64],
                )
                .map_err(search_err)?;

            // Store per-paragraph hashes
            for (i, para) in paragraphs.iter().enumerate() {
                let para_hash = xxhash_rust::xxh3::xxh3_64(para.text.as_bytes());
                self.conn
                    .execute(
                        "INSERT OR REPLACE INTO para_hashes (path, para_index, content_hash, start_line)
                         VALUES (?1, ?2, ?3, ?4)",
                        rusqlite::params![
                            rel_path,
                            i as i64,
                            format!("{:016x}", para_hash),
                            para.start_line as i64
                        ],
                    )
                    .map_err(search_err)?;
            }

            count += 1;
            progress(count, total);
        }

        Ok(())
    }

    /// Batch-insert paragraphs for a document into the FTS index.
    fn insert_paragraphs(&self, path: &str, paragraphs: &[ParagraphInfo]) -> AppResult<()> {
        for (i, para) in paragraphs.iter().enumerate() {
            self.conn
                .execute(
                    "INSERT INTO docs (path, para_index, body) VALUES (?1, ?2, ?3)",
                    rusqlite::params![path, i as i64, &para.text],
                )
                .map_err(search_err)?;
        }
        Ok(())
    }

    /// Search the index for documents matching the query.
    pub fn search(&self, query: &str, limit: usize) -> AppResult<Vec<SearchHit>> {
        // Sanitize and quote individual terms to prevent FTS5 syntax errors
        // (such as bare 'AND', 'OR', 'NOT', or leading minus '-' operators).
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| {
                let clean: String = t
                    .chars()
                    .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                    .collect();
                clean
            })
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{}\"", t.replace('"', "\"\"")))
            .collect();

        if terms.is_empty() {
            return Ok(Vec::new());
        }

        let fts_query = terms.join(" ");

        // Use FTS5 snippet() on column -1 (auto-select matching body column),
        // resolve start_line from para_hashes, and rank (bm25) for detailed results.
        let sql = format!(
            "SELECT docs.path,
                    COALESCE((SELECT p.start_line FROM para_hashes p WHERE p.path = docs.path AND p.para_index = docs.para_index LIMIT 1), 1) AS start_line,
                    snippet(docs, -1, '<mark class=\"search-highlight\">', '</mark>', '...', 64),
                    rank
             FROM docs
             WHERE docs MATCH '{}'
             ORDER BY rank
             LIMIT {}",
            fts_query.replace('\'', "''"),
            limit,
        );

        let mut stmt = self.conn.prepare(&sql).map_err(search_err)?;
        let hits = stmt
            .query_map([], |row| {
                Ok(SearchHit {
                    path: row.get::<_, String>(0)?,
                    line: row.get::<_, usize>(1)?,
                    snippet: row.get::<_, String>(2)?,
                    score: -row.get::<_, f64>(3)?, // Negate bm25 for intuitive ordering
                })
            })
            .map_err(search_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(search_err)?;

        Ok(hits)
    }

    /// Insert or update a single document in the index.
    ///
    /// Incremental strategy (P2 — paragraph-level diff):
    ///   1. Compute a document-level content hash; if unchanged since last index, skip entirely.
    ///   2. Split content into logical paragraphs; hash each paragraph individually.
    ///   3. Compare paragraph hashes against stored `para_hashes` rows.
    ///   4. Only DELETE+INSERT paragraphs whose hash differs; untouched paragraphs stay in FTS.
    ///   5. If more than 50% of paragraphs changed, fall back to full DELETE+INSERT.
    ///
    /// This avoids expensive FTS5 index rebuilds when editing a single paragraph in a
    /// large document (e.g., 1MB doc with 500 paragraphs → only 1–2 FTS rows touched).
    pub fn upsert_doc(&self, path: &str, content: &str) -> AppResult<()> {
        let content_hash = xxhash_rust::xxh3::xxh3_64(content.as_bytes());
        let hash_str = format!("{:016x}", content_hash);

        // Fast path: document-level hash unchanged → skip entirely
        let cached_hash: Option<String> = self
            .conn
            .query_row(
                "SELECT content_hash FROM doc_meta WHERE path = ?1",
                rusqlite::params![path],
                |row| row.get(0),
            )
            .ok();

        if cached_hash.as_deref() == Some(&hash_str) {
            tracing::debug!(target: "search",
                "Index skipped (content unchanged): {} ({} bytes)", path, content.len());
            return Ok(());
        }

        // Split into logical paragraphs (non-empty lines)
        let new_paragraphs = split_paragraphs(content);

        // Load stored paragraph hashes for this document
        let mut old_hashes: Vec<(i64, String)> = Vec::new(); // (para_index, content_hash)
        {
            let mut stmt = self
                .conn
                .prepare("SELECT para_index, content_hash FROM para_hashes WHERE path = ?1 ORDER BY para_index")
                .map_err(search_err)?;
            let rows = stmt
                .query_map(rusqlite::params![path], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(search_err)?;
            for r in rows.flatten() {
                old_hashes.push(r);
            }
        }

        let old_count = old_hashes.len();
        let new_count = new_paragraphs.len();

        // If no old data exists (first index), do full insert
        if old_count == 0 {
            self.conn
                .execute("DELETE FROM docs WHERE path = ?1", rusqlite::params![path])
                .map_err(search_err)?;
            self.insert_paragraphs(path, &new_paragraphs)?;
            self.update_meta_and_hashes(path, &hash_str, &new_paragraphs)?;
            tracing::debug!(target: "search",
                "Index created: {} ({} paragraphs)", path, new_count);
            return Ok(());
        }

        // Compute changed paragraph indices
        let max_check = old_count.max(new_count);
        let changed_indices: Vec<usize> = (0..max_check)
            .filter(|&i| {
                let new_hash = if i < new_count {
                    format!(
                        "{:016x}",
                        xxhash_rust::xxh3::xxh3_64(new_paragraphs[i].text.as_bytes())
                    )
                } else {
                    String::new() // paragraph deleted
                };
                let old_hash = old_hashes
                    .iter()
                    .find(|(idx, _)| *idx == i as i64)
                    .map(|(_, h)| h.clone())
                    .unwrap_or_default();
                new_hash != old_hash
            })
            .collect();

        let change_ratio = changed_indices.len() as f64 / max_check.max(1) as f64;

        // Threshold: if >50% paragraphs changed, do full rebuild (more efficient)
        if change_ratio > 0.5 {
            self.conn
                .execute("DELETE FROM docs WHERE path = ?1", rusqlite::params![path])
                .map_err(search_err)?;
            self.insert_paragraphs(path, &new_paragraphs)?;
            self.update_meta_and_hashes(path, &hash_str, &new_paragraphs)?;
            tracing::debug!(target: "search",
                "Full index rebuild ({}% paragraphs changed): {} ({} paragraphs)",
                (change_ratio * 100.0) as i32, path, new_count);
        } else {
            // Incremental update: only touch changed paragraphs
            for &idx in &changed_indices {
                // Delete old paragraph row (if it existed at this index)
                self.conn
                    .execute(
                        "DELETE FROM docs WHERE path = ?1 AND para_index = ?2",
                        rusqlite::params![path, idx as i64],
                    )
                    .map_err(search_err)?;

                // Insert new paragraph if it exists in new content
                if idx < new_count {
                    self.conn
                        .execute(
                            "INSERT INTO docs (path, para_index, body) VALUES (?1, ?2, ?3)",
                            rusqlite::params![path, idx as i64, &new_paragraphs[idx].text],
                        )
                        .map_err(search_err)?;
                }
            }

            // Handle count mismatch: remove extra old paragraphs or insert extra new ones
            if old_count > new_count {
                // Remove old paragraphs beyond new count
                for idx in new_count..old_count {
                    self.conn
                        .execute(
                            "DELETE FROM docs WHERE path = ?1 AND para_index = ?2",
                            rusqlite::params![path, idx as i64],
                        )
                        .map_err(search_err)?;
                }
            } else if new_count > old_count {
                // Insert new paragraphs beyond old count (if not already inserted above)
                for idx in (old_count..new_count).filter(|i| !changed_indices.contains(i)) {
                    self.conn
                        .execute(
                            "INSERT INTO docs (path, para_index, body) VALUES (?1, ?2, ?3)",
                            rusqlite::params![path, idx as i64, &new_paragraphs[idx].text],
                        )
                        .map_err(search_err)?;
                }
            }

            self.update_meta_and_hashes_incremental(
                path,
                &hash_str,
                &new_paragraphs,
                &changed_indices,
                old_count,
            )?;
            tracing::debug!(target: "search",
                "Incremental index update ({} / {} paragraphs changed): {}",
                changed_indices.len(), max_check, path);
        }

        Ok(())
    }

    /// Full rewrite of doc_meta and para_hashes (used for first index and >50% change).
    fn update_meta_and_hashes(
        &self,
        path: &str,
        hash_str: &str,
        paragraphs: &[ParagraphInfo],
    ) -> AppResult<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO doc_meta (path, content_hash, para_count)
                 VALUES (?1, ?2, ?3)",
                rusqlite::params![path, hash_str, paragraphs.len() as i64],
            )
            .map_err(search_err)?;

        // Clear old paragraph hashes and rewrite
        self.conn
            .execute(
                "DELETE FROM para_hashes WHERE path = ?1",
                rusqlite::params![path],
            )
            .map_err(search_err)?;

        for (i, para) in paragraphs.iter().enumerate() {
            let para_hash = xxhash_rust::xxh3::xxh3_64(para.text.as_bytes());
            self.conn
                .execute(
                    "INSERT OR REPLACE INTO para_hashes (path, para_index, content_hash, start_line)
                     VALUES (?1, ?2, ?3, ?4)",
                    rusqlite::params![
                        path,
                        i as i64,
                        format!("{:016x}", para_hash),
                        para.start_line as i64
                    ],
                )
                .map_err(search_err)?;
        }
        Ok(())
    }

    /// Incremental update of doc_meta and para_hashes — only touches changed paragraph
    /// hash rows instead of DELETE ALL + re-INSERT ALL. Used when <50% paragraphs changed.
    fn update_meta_and_hashes_incremental(
        &self,
        path: &str,
        hash_str: &str,
        paragraphs: &[ParagraphInfo],
        changed_indices: &[usize],
        old_count: usize,
    ) -> AppResult<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO doc_meta (path, content_hash, para_count)
                 VALUES (?1, ?2, ?3)",
                rusqlite::params![path, hash_str, paragraphs.len() as i64],
            )
            .map_err(search_err)?;

        // Only touch changed paragraph hash rows
        for &idx in changed_indices {
            if idx < paragraphs.len() {
                let para_hash = xxhash_rust::xxh3::xxh3_64(paragraphs[idx].text.as_bytes());
                self.conn
                    .execute(
                        "INSERT OR REPLACE INTO para_hashes (path, para_index, content_hash, start_line)
                         VALUES (?1, ?2, ?3, ?4)",
                        rusqlite::params![
                            path,
                            idx as i64,
                            format!("{:016x}", para_hash),
                            paragraphs[idx].start_line as i64
                        ],
                    )
                    .map_err(search_err)?;
            } else {
                // Paragraph was deleted (old_count > new_count)
                self.conn
                    .execute(
                        "DELETE FROM para_hashes WHERE path = ?1 AND para_index = ?2",
                        rusqlite::params![path, idx as i64],
                    )
                    .map_err(search_err)?;
            }
        }

        // Handle removed paragraphs beyond new_count
        if old_count > paragraphs.len() {
            for idx in paragraphs.len()..old_count {
                self.conn
                    .execute(
                        "DELETE FROM para_hashes WHERE path = ?1 AND para_index = ?2",
                        rusqlite::params![path, idx as i64],
                    )
                    .map_err(search_err)?;
            }
        }
        Ok(())
    }

    /// Remove a document from the index.
    ///
    /// Called from the Tauri `remove_doc` command when a file is deleted.
    pub fn remove_doc(&self, path: &str) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM docs WHERE path = ?1", rusqlite::params![path])
            .map_err(search_err)?;
        self.conn
            .execute(
                "DELETE FROM doc_meta WHERE path = ?1",
                rusqlite::params![path],
            )
            .map_err(search_err)?;
        self.conn
            .execute(
                "DELETE FROM para_hashes WHERE path = ?1",
                rusqlite::params![path],
            )
            .map_err(search_err)?;
        Ok(())
    }

    /// Remove index entries for files that no longer exist on disk.
    /// Walks all indexed paths and verifies file existence.
    /// Returns the number of documents removed.
    pub fn cleanup_orphans(&self, root: &Path) -> AppResult<usize> {
        let mut stmt = self
            .conn
            .prepare("SELECT DISTINCT path FROM docs")
            .map_err(search_err)?;

        let paths: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(search_err)?
            .filter_map(|r| r.ok())
            .collect();

        let mut removed = 0;
        for rel_path in &paths {
            let full_path = root.join(rel_path);
            if !full_path.exists() {
                self.remove_doc(rel_path)?;
                removed += 1;
                tracing::info!(target: "search", "Removed orphaned index entry: {}", rel_path);
            }
        }

        Ok(removed)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParagraphInfo {
    pub start_line: usize,
    pub text: String,
}

/// Split markdown content into logical paragraphs for per-paragraph indexing.
///
/// A "paragraph" is a contiguous block of non-empty text lines separated by
/// one or more blank lines. This mirrors how markdown parsers (including comrak)
/// define paragraph boundaries, ensuring that editing a single paragraph only
/// touches its corresponding FTS row.
fn split_paragraphs(content: &str) -> Vec<ParagraphInfo> {
    let mut paragraphs: Vec<ParagraphInfo> = Vec::new();
    let mut current = String::new();
    let mut current_start_line = 1;
    let mut in_para = false;

    for (line_idx, line) in content.lines().enumerate() {
        let line_num = line_idx + 1;
        if line.trim().is_empty() {
            if in_para && !current.is_empty() {
                paragraphs.push(ParagraphInfo {
                    start_line: current_start_line,
                    text: current,
                });
                current = String::new();
                in_para = false;
            }
        } else {
            if !in_para {
                current_start_line = line_num;
                in_para = true;
            } else {
                current.push('\n');
            }
            current.push_str(line);
        }
    }

    if in_para && !current.is_empty() {
        paragraphs.push(ParagraphInfo {
            start_line: current_start_line,
            text: current,
        });
    }

    if paragraphs.is_empty() {
        paragraphs.push(ParagraphInfo {
            start_line: 1,
            text: String::new(),
        });
    }

    paragraphs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_index_create_and_search() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("test.db");

        let idx = SearchIndex::new(&db_path).unwrap();

        // Verify FTS table was created
        let table_count: i64 = idx
            .conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='docs'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(table_count > 0, "FTS table 'docs' should exist");

        idx.upsert_doc(
            "test1.md",
            "# Hello World\n\nThis is a markdown document about testing.",
        )
        .unwrap();
        idx.upsert_doc("test2.md", "# Another File\n\nUnrelated content here.")
            .unwrap();

        // Verify rows were inserted — now per-paragraph, so doc1 has 2 rows, doc2 has 2 rows
        let row_count: i64 = idx
            .conn
            .query_row("SELECT count(*) FROM docs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(row_count, 4, "Should have 4 paragraph rows in FTS index");

        // Verify para_hashes table populated
        let para_count: i64 = idx
            .conn
            .query_row("SELECT count(*) FROM para_hashes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(para_count, 4, "Should have 4 paragraph hash entries");

        // Try a simple FTS match directly
        let match_count: i64 = idx
            .conn
            .query_row(
                "SELECT count(*) FROM docs WHERE docs MATCH 'markdown'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            match_count > 0,
            "FTS MATCH for 'markdown' should return results"
        );

        let results = idx.search("markdown", 10).unwrap();
        assert!(!results.is_empty());
        assert!(results.iter().any(|h| h.path == "test1.md"));
        assert_eq!(results[0].line, 3, "Hit should record 1-based start line (line 3)");

        // Test incremental update: changing one paragraph should only touch that row
        idx.upsert_doc(
            "test1.md",
            "# Hello World\n\nThis paragraph now mentions incremental indexing.",
        )
        .unwrap();

        // Row count should remain 4 (no extra rows from full rebuild)
        let row_count2: i64 = idx
            .conn
            .query_row("SELECT count(*) FROM docs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            row_count2, 4,
            "Incremental update should not add/remove rows"
        );

        // Test search still works after incremental update
        let results2 = idx.search("incremental", 10).unwrap();
        assert!(!results2.is_empty());
        assert!(results2.iter().any(|h| h.path == "test1.md"));
        assert_eq!(results2[0].line, 3, "Incremental update should preserve correct line number");
        assert!(results2[0].snippet.contains("<mark class=\"search-highlight\">incremental</mark>"));

        // Test search with FTS reserved keywords/operators (AND, OR, NOT, leading minus) never error
        let results_and = idx.search("AND", 10).unwrap();
        let _ = results_and;
        let results_minus = idx.search("-incremental", 10).unwrap();
        assert!(!results_minus.is_empty());
    }
}
