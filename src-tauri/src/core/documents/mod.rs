pub mod cache;
pub mod detector;
pub mod extensions;
pub mod image;
pub mod index_extractors;
pub mod kinds;
pub mod open;
pub mod pdf;
pub mod pdf_render;
pub mod text;

#[cfg(test)]
mod tests;

pub use cache::{document_cache_root, prune_cache_dir};
pub use extensions::is_supported_extension;
pub use kinds::DocumentKind;
pub use open::{extract_document_text, open_document, DocumentOpenResult};
