use std::path::Path;

use rusqlite::Connection;

use crate::core::util::OptionalExt;
use crate::error::{AppError, AppResult};

/// Helper to convert rusqlite errors into cache-scoped AppErrors.
fn cache_err(e: rusqlite::Error) -> AppError {
    tracing::warn!(target: "cache", "render cache sqlite error: {}", e);
    AppError::Cache(e.to_string())
}

/// Persistent render cache backed by SQLite.
/// Keyed by (domain, hash) pairs; stores rendered HTML.
pub struct RenderCache {
    conn: Connection,
}

impl RenderCache {
    /// Open or create the render cache database.
    pub fn new(db_path: &Path) -> AppResult<Self> {
        let conn = Connection::open(db_path).map_err(cache_err)?;

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS render_cache (
                domain TEXT NOT NULL,
                hash TEXT NOT NULL,
                html TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (domain, hash)
            );",
        )
        .map_err(cache_err)?;

        Ok(Self { conn })
    }

    /// Get cached HTML for a given domain and content hash.
    pub fn get(&self, domain: &str, hash: &str) -> AppResult<Option<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT html FROM render_cache WHERE domain = ?1 AND hash = ?2")
            .map_err(cache_err)?;

        let result = stmt
            .query_row(rusqlite::params![domain, hash], |row| {
                row.get::<_, String>(0)
            })
            .optional()
            .map_err(cache_err)?;

        match result {
            Some(html) => Ok(Some(html)),
            None => Ok(None),
        }
    }

    /// Store rendered HTML in the cache.
    pub fn set(&self, domain: &str, hash: &str, html: &str) -> AppResult<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO render_cache (domain, hash, html, updated_at)
             VALUES (?1, ?2, ?3, datetime('now'))",
                rusqlite::params![domain, hash, html],
            )
            .map_err(cache_err)?;
        Ok(())
    }

    /// Invalidate all cached entries for a given domain.
    /// Returns the number of entries removed.
    /// Used when e.g. theme changes invalidate all code/math renderings.
    pub fn invalidate_domain(&self, domain: &str) -> AppResult<usize> {
        let count = self
            .conn
            .execute(
                "DELETE FROM render_cache WHERE domain = ?1",
                rusqlite::params![domain],
            )
            .map_err(cache_err)?;
        Ok(count)
    }

    /// Remove ALL cache entries. Returns the number removed.
    pub fn clear_all(&self) -> AppResult<usize> {
        let count = self
            .conn
            .execute("DELETE FROM render_cache", [])
            .map_err(cache_err)?;
        Ok(count)
    }

    /// Remove entries older than the given number of days.
    pub fn prune_older_than(&self, days: i64) -> AppResult<usize> {
        let count = self
            .conn
            .execute(
                "DELETE FROM render_cache WHERE updated_at < datetime('now', ?1)",
                rusqlite::params![format!("-{} days", days)],
            )
            .map_err(cache_err)?;
        Ok(count)
    }

    /// Estimate the total cache size in bytes by summing HTML content lengths.
    /// Uses SQLite LENGTH() for efficient estimation without pulling data to Rust.
    pub fn estimate_size(&self) -> AppResult<usize> {
        let size: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(LENGTH(html)), 0) FROM render_cache",
                [],
                |r| r.get(0),
            )
            .map_err(cache_err)?;
        Ok(size as usize)
    }

    /// Prune the cache to fit within a size budget (bytes), removing the
    /// least recently updated entries first (by updated_at ASC).
    /// Returns the number of entries removed.
    pub fn prune_to_size(&self, max_size_bytes: usize) -> AppResult<usize> {
        let current = self.estimate_size()?;
        if current <= max_size_bytes {
            return Ok(0);
        }

        // Delete oldest entries whose cumulative content length exceeds the budget.
        // The subquery selects rows ordered by updated_at ASC and computes a running
        // total of LENGTH(html). We delete until the running total covers the excess.
        let excess = (current - max_size_bytes) as i64;
        let count: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(removed), 0) FROM (
                    SELECT 1 AS removed FROM render_cache
                    WHERE (
                        SELECT COALESCE(SUM(LENGTH(rc2.html)), 0) FROM render_cache AS rc2
                        WHERE rc2.updated_at <= render_cache.updated_at
                        AND rc2.rowid <= render_cache.rowid
                    ) <= ?1
                    ORDER BY updated_at ASC
                )",
                rusqlite::params![excess],
                |r| r.get(0),
            )
            .map_err(cache_err)?;

        if count > 0 {
            let deleted = self
                .conn
                .execute(
                    "DELETE FROM render_cache WHERE rowid IN (
                        SELECT rowid FROM render_cache ORDER BY updated_at ASC LIMIT ?1
                    )",
                    rusqlite::params![count],
                )
                .map_err(cache_err)?;
            return Ok(deleted);
        }

        // Fallback: if running-total approach returns 0, delete oldest 10% of entries
        let total_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM render_cache", [], |r| r.get(0))
            .map_err(cache_err)?;

        let to_remove = (total_count / 10).max(1);
        let deleted = self
            .conn
            .execute(
                "DELETE FROM render_cache WHERE rowid IN (
                    SELECT rowid FROM render_cache ORDER BY updated_at ASC LIMIT ?1
                )",
                rusqlite::params![to_remove],
            )
            .map_err(cache_err)?;
        Ok(deleted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cache_set_and_get() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("cache.db");

        let cache = RenderCache::new(&db_path).unwrap();

        // Initially empty
        assert!(cache.get("math", "abc123").unwrap().is_none());

        // Set and retrieve
        cache.set("math", "abc123", "<span>E=mc²</span>").unwrap();
        let result = cache.get("math", "abc123").unwrap();
        assert_eq!(result, Some("<span>E=mc²</span>".to_string()));
    }

    #[test]
    fn test_cache_invalidate_domain() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("cache.db");

        let cache = RenderCache::new(&db_path).unwrap();

        cache.set("math", "hash1", "one").unwrap();
        cache.set("math", "hash2", "two").unwrap();
        cache.set("code", "hash3", "three").unwrap();

        let removed = cache.invalidate_domain("math").unwrap();
        assert_eq!(removed, 2);

        // Math entries gone
        assert!(cache.get("math", "hash1").unwrap().is_none());
        // Code entry still there
        assert!(cache.get("code", "hash3").unwrap().is_some());
    }
}
