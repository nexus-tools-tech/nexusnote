use crate::core::patch::fuzzy_replace::replace_with_flex_match;
use crate::error::{AppError, AppResult};

/// Apply a search-and-replace edit with line-ending normalization and flexible matching.
pub fn apply_search_replace(
    content: &str,
    old_string: &str,
    new_string: &str,
    replace_all: bool,
) -> AppResult<String> {
    match replace_with_flex_match(content, old_string, new_string, replace_all) {
        Ok(updated) => Ok(updated),
        Err(err) => {
            if let AppError::Agent(msg) = &err {
                tracing::warn!(
                    target: "patch",
                    replace_all,
                    old_len = old_string.len(),
                    new_len = new_string.len(),
                    reason = %msg,
                    "search_replace failed"
                );
            }
            Err(err)
        }
    }
}
