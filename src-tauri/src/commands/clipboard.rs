#[tauri::command]
pub fn read_clipboard_text() -> Result<Option<String>, String> {
    tracing::info!(target: "clipboard", "read_clipboard_text");
    let mut clipboard = arboard::Clipboard::new().map_err(|e| {
        tracing::error!(target: "clipboard", "read_clipboard_text: init failed: {e}");
        e.to_string()
    })?;
    match clipboard.get_text() {
        Ok(text) => {
            tracing::info!(
                target: "clipboard",
                "read_clipboard_text: got text len={}",
                text.len()
            );
            Ok(Some(text))
        }
        Err(arboard::Error::ContentNotAvailable) => Ok(None),
        Err(e) => {
            tracing::warn!(target: "clipboard", "read_clipboard_text failed: {e}");
            Err(e.to_string())
        }
    }
}
