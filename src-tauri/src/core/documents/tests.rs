#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::core::documents::detector;
    use crate::core::documents::extensions::extension_from_path;
    use crate::core::documents::index_extractors;
    use crate::core::documents::kinds::DocumentKind;

    #[test]
    fn extension_from_path_normalizes() {
        assert_eq!(
            extension_from_path(Path::new("C:\\a\\file.MD")),
            Some("md".to_string())
        );
        assert_eq!(
            extension_from_path(Path::new("/tmp/x.pdf")),
            Some("pdf".to_string())
        );
    }

    #[test]
    fn detect_kind_by_extension_for_pdf() {
        let tmp = std::env::temp_dir().join(format!("nexusnote-test-{}.pdf", std::process::id()));
        std::fs::write(&tmp, b"%PDF-1.4\n").unwrap();
        let kind = detector::detect_kind(&tmp).unwrap();
        assert!(matches!(kind, DocumentKind::Binary { .. }));
        let _ = std::fs::remove_file(tmp);
    }

    #[test]
    fn detect_kind_by_extension_for_image() {
        let tmp = std::env::temp_dir().join(format!("nexusnote-test-{}.png", std::process::id()));
        // Minimal PNG header (8-byte signature + IHDR chunk stub)
        let png_stub: [u8; 24] = [
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        ];
        std::fs::write(&tmp, png_stub).unwrap();
        let kind = detector::detect_kind(&tmp).unwrap();
        assert!(matches!(kind, DocumentKind::Binary { .. }));
        let _ = std::fs::remove_file(tmp);
    }

    #[test]
    fn image_extractor_returns_empty_for_missing_file() {
        let p = Path::new("/nonexistent/image.png");
        let text = index_extractors::extract_for_index(p);
        assert!(text.is_err() || text.unwrap().is_empty());
    }

    #[test]
    fn load_pdf_meta_rejects_invalid_pdf_bytes() {
        let tmp = std::env::temp_dir().join(format!("nexusnote-meta-{}.pdf", std::process::id()));
        std::fs::write(&tmp, b"%PDF-1.4\n").unwrap();
        assert!(crate::core::documents::pdf::load_pdf_meta(&tmp).is_err());
        let _ = std::fs::remove_file(tmp);
    }
}
