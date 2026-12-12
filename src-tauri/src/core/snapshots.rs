use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;

use crate::core::util::OptionalExt;
use crate::error::{AppError, AppResult};

/// Helper to convert rusqlite errors into snapshot-scoped AppErrors.
fn snap_err(e: rusqlite::Error) -> AppError {
    tracing::warn!(target: "snapshots", "snapshot sqlite error: {}", e);
    AppError::Snapshot(e.to_string())
}

/// A snapshot summary (without content) for listing.
#[derive(Debug, Clone, Serialize)]
pub struct SnapshotSummary {
    pub id: i64,
    pub path: String,
    pub content_hash: String,
    pub size_bytes: i64,
    pub created_at: String,
    pub label: String,
}

/// A full snapshot including document content (for restore).
#[derive(Debug, Clone, Serialize)]
pub struct SnapshotDetail {
    pub id: i64,
    pub path: String,
    pub content_hash: String,
    pub content: String,
    pub size_bytes: i64,
    pub created_at: String,
    pub label: String,
}

/// SQLite-backed version snapshot store.
///
/// Saves pre-save document snapshots so users can browse and restore
/// earlier versions. Stored in the same app data directory as the
/// render cache and search index.
pub struct SnapshotStore {
    conn: Connection,
}

impl SnapshotStore {
    /// Open or create the snapshot database.
    pub fn new(db_path: &Path) -> AppResult<Self> {
        let conn = Connection::open(db_path).map_err(snap_err)?;

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                content TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                label TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_snapshots_path ON snapshots(path);
            CREATE INDEX IF NOT EXISTS idx_snapshots_created ON snapshots(created_at);",
        )
        .map_err(snap_err)?;

        Ok(Self { conn })
    }

    /// Save a new snapshot.
    /// Returns the snapshot ID.
    pub fn save(
        &self,
        path: &str,
        content_hash: &str,
        content: &str,
        label: &str,
    ) -> AppResult<i64> {
        let size = content.len() as i64;
        self.conn
            .execute(
                "INSERT INTO snapshots (path, content_hash, content, size_bytes, label)
             VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![path, content_hash, content, size, label],
            )
            .map_err(snap_err)?;
        Ok(self.conn.last_insert_rowid())
    }

    /// List snapshots for a document, newest first.
    pub fn list(&self, path: &str, limit: usize) -> AppResult<Vec<SnapshotSummary>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, path, content_hash, size_bytes, created_at, label
             FROM snapshots WHERE path = ?1
             ORDER BY created_at DESC
             LIMIT ?2",
            )
            .map_err(snap_err)?;

        let results = stmt
            .query_map(rusqlite::params![path, limit as i64], |row| {
                Ok(SnapshotSummary {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    content_hash: row.get(2)?,
                    size_bytes: row.get(3)?,
                    created_at: row.get(4)?,
                    label: row.get(5)?,
                })
            })
            .map_err(snap_err)?;

        let mut snapshots = Vec::new();
        for result in results {
            snapshots.push(result.map_err(snap_err)?);
        }
        Ok(snapshots)
    }

    /// Get a full snapshot by ID (includes content for restore).
    pub fn get(&self, id: i64) -> AppResult<Option<SnapshotDetail>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, path, content_hash, content, size_bytes, created_at, label
             FROM snapshots WHERE id = ?1",
            )
            .map_err(snap_err)?;

        let result = stmt
            .query_row(rusqlite::params![id], |row| {
                Ok(SnapshotDetail {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    content_hash: row.get(2)?,
                    content: row.get(3)?,
                    size_bytes: row.get(4)?,
                    created_at: row.get(5)?,
                    label: row.get(6)?,
                })
            })
            .optional()
            .map_err(snap_err)?;

        Ok(result)
    }

    /// Prune snapshots for a given path, keeping only the most recent `keep` entries.
    /// Returns the number of deleted rows.
    pub fn prune(&self, path: &str, keep: usize) -> AppResult<usize> {
        let count = self
            .conn
            .execute(
                "DELETE FROM snapshots WHERE id IN (
                SELECT id FROM snapshots WHERE path = ?1
                ORDER BY created_at DESC
                LIMIT -1 OFFSET ?2
            )",
                rusqlite::params![path, keep as i64],
            )
            .map_err(snap_err)?;
        Ok(count)
    }

    /// Get the total size in bytes of all snapshots for a given path.
    pub fn total_size(&self, path: &str) -> AppResult<i64> {
        let result: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(size_bytes), 0) FROM snapshots WHERE path = ?1",
                rusqlite::params![path],
                |row| row.get(0),
            )
            .map_err(snap_err)?;
        Ok(result)
    }

    /// Prune oldest snapshots for a path until total size is under max_size_bytes.
    /// Keeps at least `min_keep` snapshots regardless of size.
    /// Returns the number of deleted rows.
    pub fn prune_by_size(
        &self,
        path: &str,
        max_size_bytes: i64,
        min_keep: usize,
    ) -> AppResult<usize> {
        let mut total_deleted = 0;
        loop {
            let size = self.total_size(path)?;
            if size <= max_size_bytes {
                break;
            }
            // Delete the single oldest snapshot, but keep at least min_keep
            let deleted = self
                .conn
                .execute(
                    "DELETE FROM snapshots WHERE id = (
                    SELECT id FROM snapshots WHERE path = ?1
                    ORDER BY created_at ASC LIMIT 1
                ) AND (SELECT COUNT(*) FROM snapshots WHERE path = ?1) > ?2",
                    rusqlite::params![path, min_keep as i64],
                )
                .map_err(snap_err)?;
            if deleted == 0 {
                break;
            }
            total_deleted += deleted;
        }
        Ok(total_deleted)
    }

    /// Delete a single snapshot by ID.
    pub fn delete(&self, id: i64) -> AppResult<bool> {
        let count = self
            .conn
            .execute("DELETE FROM snapshots WHERE id = ?1", rusqlite::params![id])
            .map_err(snap_err)?;
        Ok(count > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_snapshot_save_and_list() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("snapshots.db");
        let store = SnapshotStore::new(&db_path).unwrap();

        let hash1 = "abc123";
        let hash2 = "def456";

        store
            .save("/test/doc.md", hash1, "# Hello\n\nWorld.", "manual save")
            .unwrap();
        store
            .save("/test/doc.md", hash2, "# Hello\n\nUpdated.", "autosave")
            .unwrap();

        let list = store.list("/test/doc.md", 10).unwrap();
        assert_eq!(list.len(), 2);
        // Ordering is by created_at DESC (second precision), so either order is valid
        let labels: Vec<&str> = list.iter().map(|s| s.label.as_str()).collect();
        assert!(labels.contains(&"manual save"));
        assert!(labels.contains(&"autosave"));
    }

    #[test]
    fn test_snapshot_get_and_restore() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("snapshots.db");
        let store = SnapshotStore::new(&db_path).unwrap();

        let id = store
            .save("/test/doc.md", "hash", "Content here", "test")
            .unwrap();
        let detail = store.get(id).unwrap();
        assert!(detail.is_some());
        assert_eq!(detail.unwrap().content, "Content here");
    }

    #[test]
    fn test_snapshot_prune() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("snapshots.db");
        let store = SnapshotStore::new(&db_path).unwrap();

        for i in 0..10 {
            store
                .save(
                    "/test/doc.md",
                    &format!("hash{}", i),
                    &format!("Content {}", i),
                    "",
                )
                .unwrap();
        }

        assert_eq!(store.list("/test/doc.md", 100).unwrap().len(), 10);
        let deleted = store.prune("/test/doc.md", 5).unwrap();
        assert_eq!(deleted, 5);
        assert_eq!(store.list("/test/doc.md", 100).unwrap().len(), 5);
    }

    /// Sprint 2.3: Verify prune_by_size caps total snapshot size per path.
    ///
    /// Simulates saving a 1MB document 10 times—each save stores the full content.
    /// After pruning, total size for the path must not exceed MAX_SNAPSHOT_SIZE_PER_PATH,
    /// and at least 1 snapshot must remain (min_keep=1).
    #[test]
    fn test_snapshot_prune_by_size() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("snapshots.db");
        let store = SnapshotStore::new(&db_path).unwrap();

        // Simulate a ~100KB document body (1000 lines of 100 chars each)
        let line = "x".repeat(100);
        let content: String = (0..1000)
            .map(|_| line.as_str())
            .collect::<Vec<&str>>()
            .join("\n");
        assert!(content.len() > 90_000, "content should be ~100KB");

        // Save 10 times — total raw size would be ~1MB
        for i in 0..10 {
            store
                .save(
                    "/test/doc.md",
                    &format!("hash{}", i),
                    &content,
                    &format!("save {}", i),
                )
                .unwrap();
        }

        // Before prune: all 10 snapshots exist
        let before = store.list("/test/doc.md", 100).unwrap();
        assert_eq!(
            before.len(),
            10,
            "all 10 snapshots should exist before prune"
        );

        // Total size before pruning
        let total_before = store.total_size("/test/doc.md").unwrap();
        assert!(
            total_before > 900_000,
            "total size before prune should be ~1MB, got {}",
            total_before
        );

        // Prune by size: max 500KB, keep at least 1
        let deleted = store.prune_by_size("/test/doc.md", 500_000, 1).unwrap();
        assert!(deleted > 0, "should have deleted at least one snapshot");

        // After prune: total size <= 500KB, and at least 1 snapshot remains
        let after = store.list("/test/doc.md", 100).unwrap();
        assert!(
            !after.is_empty(),
            "at least 1 snapshot should remain after prune_by_size"
        );
        assert!(
            after.len() < 10,
            "some snapshots should have been deleted, got {} remaining",
            after.len()
        );

        let total_after = store.total_size("/test/doc.md").unwrap();
        assert!(
            total_after <= 500_000,
            "total size after prune should be <= 500KB, got {}",
            total_after
        );

        // Verify min_keep works: ensure at least 1 snapshot is always kept
        // even if size exceeds limit
        let huge_content = "H".repeat(600_000); // 600KB single snapshot
        store
            .save("/test/doc.md", "huge", &huge_content, "big save")
            .unwrap();

        let deleted2 = store.prune_by_size("/test/doc.md", 100_000, 1).unwrap();
        // Should delete all snapshots except the newest (min_keep=1)
        let remaining = store.list("/test/doc.md", 100).unwrap();
        assert!(
            !remaining.is_empty(),
            "min_keep=1 should preserve at least 1 snapshot, got {}",
            remaining.len()
        );
        assert!(deleted2 > 0, "should have pruned old snapshots");
    }
}
