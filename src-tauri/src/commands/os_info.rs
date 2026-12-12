use serde::Serialize;

#[derive(Serialize)]
pub struct OsInfo {
    pub hostname: String,
    pub platform: String,
    pub home_dir: String,
    pub locale: String,
    pub distribution: String,
}

#[tauri::command]
pub fn get_os_info() -> OsInfo {
    tracing::debug!(target: "os_info", "get_os_info invoked");
    let distribution = if crate::commands::protocol::is_msix_packaged() {
        "msix-store".to_string()
    } else {
        "direct".to_string()
    };

    OsInfo {
        hostname: hostname::get()
            .ok()
            .and_then(|h| h.into_string().ok())
            .unwrap_or_else(|| "unknown".to_string()),
        platform: std::env::consts::OS.to_string(),
        home_dir: std::env::var("USERPROFILE")
            .or_else(|_| std::env::var("HOME"))
            .unwrap_or_else(|_| "unknown".to_string()),
        locale: get_system_locale(),
        distribution,
    }
}

#[cfg(target_os = "windows")]
fn get_system_locale() -> String {
    unsafe {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;
        extern "system" {
            fn GetUserDefaultLocaleName(lpLocaleName: *mut u16, cchLocaleName: i32) -> i32;
        }
        let mut buf = [0u16; 85];
        let len = GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32);
        if len > 1 {
            let s = OsString::from_wide(&buf[..(len as usize - 1)]);
            return s.to_string_lossy().to_string();
        }
    }
    std::env::var("LC_ALL")
        .or_else(|_| std::env::var("LC_MESSAGES"))
        .or_else(|_| std::env::var("LANG"))
        .unwrap_or_else(|_| "en-US".to_string())
}

#[cfg(not(target_os = "windows"))]
fn get_system_locale() -> String {
    std::env::var("LC_ALL")
        .or_else(|_| std::env::var("LC_MESSAGES"))
        .or_else(|_| std::env::var("LANG"))
        .unwrap_or_else(|_| "en-US".to_string())
}
