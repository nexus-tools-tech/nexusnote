#[cfg(target_os = "windows")]
const APP_REGISTRY_NAME: &str = "NexusNote";
#[cfg(target_os = "windows")]
const PROG_ID: &str = "NexusNote.Markdown";

#[tauri::command]
pub fn is_default_markdown_handler() -> Result<bool, String> {
    tracing::debug!(target: "file_association", "is_default_markdown_handler invoked");
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_name = exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();
        let exe_path_str = exe.to_string_lossy().to_lowercase();

        let check_command = |cmd: &str| -> bool {
            let lower = cmd.to_lowercase();
            if !exe_name.is_empty() && lower.contains(&exe_name) {
                return true;
            }
            if !exe_path_str.is_empty() && lower.contains(&exe_path_str) {
                return true;
            }
            false
        };

        let get_open_cmd = |prog_id: &str| -> Option<String> {
            let subkey = format!(r"Software\Classes\{prog_id}\shell\open\command");
            if let Some(cmd) = crate::commands::protocol::reg_get_hkcu(&subkey, None) {
                return Some(cmd);
            }
            let cr_subkey = format!(r"{prog_id}\shell\open\command");
            if let Some(cmd) = crate::commands::protocol::reg_get_hkcr(&cr_subkey, None) {
                return Some(cmd);
            }
            None
        };

        // Under MSIX package container, associations are handled by AppxManifest ProgIds
        if crate::commands::protocol::is_msix_packaged() {
            if let Some(prog_id) = crate::commands::protocol::reg_get_hkcu(
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.md\UserChoice",
                Some("ProgId"),
            ) {
                let lower = prog_id.to_lowercase();
                if lower.contains("nexusnote") || lower.contains("appx") {
                    return Ok(true);
                }
            }
        }

        // 1. Check HKCU UserChoice
        if let Some(prog_id) = crate::commands::protocol::reg_get_hkcu(
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.md\UserChoice",
            Some("ProgId"),
        ) {
            if let Some(cmd) = get_open_cmd(&prog_id) {
                if check_command(&cmd) {
                    return Ok(true);
                }
            }
        }

        // 2. Check HKCU\Software\Classes\.md default ProgId
        if let Some(prog_id) = crate::commands::protocol::reg_get_hkcu(r"Software\Classes\.md", None) {
            if let Some(cmd) = get_open_cmd(&prog_id) {
                if check_command(&cmd) {
                    return Ok(true);
                }
            }
        }

        // 3. Check HKCR\.md default ProgId
        if let Some(prog_id) = crate::commands::protocol::reg_get_hkcr(r".md", None) {
            if let Some(cmd) = get_open_cmd(&prog_id) {
                if check_command(&cmd) {
                    return Ok(true);
                }
            }
        }

        Ok(false)
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(true)
    }
}

#[tauri::command]
pub fn register_as_default_markdown_handler() -> Result<(), String> {
    tracing::info!(
        target: "file_association",
        "register_as_default_markdown_handler invoked"
    );
    #[cfg(target_os = "windows")]
    {
        if crate::commands::protocol::is_msix_packaged() {
            tracing::info!(
                target: "file_association",
                "MSIX container detected: file associations are declared in AppxManifest, opening Windows Default Apps settings directly"
            );
            let _ = open_windows_default_apps_settings();
            return Ok(());
        }

        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut exe_str = exe
            .canonicalize()
            .unwrap_or_else(|_| exe.clone())
            .to_string_lossy()
            .replace('/', "\\");
        if let Some(stripped) = exe_str.strip_prefix(r"\\?\") {
            exe_str = stripped.to_string();
        }
        let command = format!("\"{exe_str}\" \"%1\"");

        // 1. Register ProgId in HKCU\Software\Classes
        let prog_id_key = format!(r"Software\Classes\{PROG_ID}");
        crate::commands::protocol::reg_set_hkcu(&prog_id_key, None, "Markdown Document")?;
        crate::commands::protocol::reg_set_hkcu(
            &format!(r"{prog_id_key}\DefaultIcon"),
            None,
            &format!("{exe_str},0"),
        )?;
        crate::commands::protocol::reg_set_hkcu(
            &format!(r"{prog_id_key}\shell\open\command"),
            None,
            &command,
        )?;

        // Also register .md, .markdown, .mdx direct class associations in HKCU
        for ext in &["md", "markdown", "mdx"] {
            let ext_key = format!(r"Software\Classes\.{ext}");
            let _ = crate::commands::protocol::reg_set_hkcu(&ext_key, None, PROG_ID);
        }

        // 2. Register Application Capabilities in HKCU\Software\NexusNote\Capabilities
        let cap_path = format!(r"Software\{APP_REGISTRY_NAME}\Capabilities");
        crate::commands::protocol::reg_set_hkcu(&cap_path, Some("ApplicationName"), APP_REGISTRY_NAME)?;
        crate::commands::protocol::reg_set_hkcu(
            &cap_path,
            Some("ApplicationDescription"),
            "NexusNote Document Center",
        )?;

        let extensions = [
            "md", "markdown", "mdx", "txt", "text", "log", "pdf",
            "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico",
        ];

        for ext in &extensions {
            crate::commands::protocol::reg_set_hkcu(
                &format!(r"{cap_path}\FileAssociations"),
                Some(&format!(".{ext}")),
                PROG_ID,
            )?;
            crate::commands::protocol::reg_set_hkcu(
                &format!(r"Software\Classes\.{ext}\OpenWithProgids"),
                Some(PROG_ID),
                "",
            )?;
            crate::commands::protocol::reg_set_hkcu(
                &format!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.{ext}\OpenWithProgids"),
                Some(PROG_ID),
                "",
            )?;
        }

        // 3. Register in RegisteredApplications
        crate::commands::protocol::reg_set_hkcu(
            r"Software\RegisteredApplications",
            Some(APP_REGISTRY_NAME),
            &format!(r"Software\{APP_REGISTRY_NAME}\Capabilities"),
        )?;

        // 4. On Windows 10/11, Microsoft protects UserChoice with user hashes to prevent
        // silent hijacking. The officially supported and best way to let the user make NexusNote
        // the default is to open the Windows Default Apps settings page targeting our capabilities.
        let _ = open_windows_default_apps_settings();

        // 5. Notify Shell with SHCNF_FLUSHNOWAIT (non-blocking) ONLY because the user
        // explicitly chose to register as default handler.
        crate::commands::protocol::notify_assoc_changed_nonblocking();

        tracing::info!(
            target: "file_association",
            "Successfully registered NexusNote file associations and capabilities"
        );
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn open_windows_default_apps_settings() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    // Try opening Windows 10/11 Default Apps settings directly targeted to our registered app
    let uri = format!("ms-settings:defaultapps?registeredAppMachinePath=Software\\{APP_REGISTRY_NAME}\\Capabilities");
    let status = std::process::Command::new("cmd")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/c", "start", "", &uri])
        .status();

    if let Ok(st) = status {
        if st.success() {
            return Ok(());
        }
    }

    // Fallback: general default apps settings
    let _ = std::process::Command::new("cmd")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/c", "start", "", "ms-settings:defaultapps"])
        .status();

    Ok(())
}
