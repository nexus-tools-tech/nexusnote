mod fuzzy_replace;
mod line_range;
mod search_replace;
mod text_eol;
mod unified_diff;

pub use line_range::apply_line_range;
pub use search_replace::apply_search_replace;
pub use unified_diff::{apply_unified_diff, compute_unified_diff, PatchFileChange};
