use std::sync::Mutex;
use std::time::{Duration, Instant};

static PROXY_CACHE: Mutex<Option<(Instant, Option<String>)>> = Mutex::new(None);
const PROXY_CACHE_TTL: Duration = Duration::from_secs(60);

/// Synchronously retrieve the cached proxy URL, or perform quick in-process registry lookup.
/// Used by Rust internals (e.g. reqwest client builder).
pub fn get_cached_system_proxy_url() -> Option<String> {
    if let Ok(guard) = PROXY_CACHE.lock() {
        if let Some((cached_at, ref url)) = *guard {
            if cached_at.elapsed() < PROXY_CACHE_TTL {
                return url.clone();
            }
        }
    }

    let detected = detect_system_proxy();
    if let Ok(mut guard) = PROXY_CACHE.lock() {
        *guard = Some((Instant::now(), detected.clone()));
    }
    detected
}

/// Tauri command to get the system proxy URL.
/// Marked async so it runs on Tokio's async pool and never blocks the Win32 message loop or IPC dispatch thread.
#[tauri::command]
pub async fn get_system_proxy_url() -> Option<String> {
    if let Ok(guard) = PROXY_CACHE.lock() {
        if let Some((cached_at, ref url)) = *guard {
            if cached_at.elapsed() < PROXY_CACHE_TTL {
                return url.clone();
            }
        }
    }

    tauri::async_runtime::spawn_blocking(|| {
        let detected = detect_system_proxy();
        if let Ok(mut guard) = PROXY_CACHE.lock() {
            *guard = Some((Instant::now(), detected.clone()));
        }
        detected
    })
    .await
    .unwrap_or(None)
}

fn detect_system_proxy() -> Option<String> {
    tracing::debug!(target: "settings", "detect_system_proxy");
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let settings = match hkcu.open_subkey_with_flags(
            r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
            KEY_READ,
        ) {
            Ok(key) => key,
            Err(e) => {
                tracing::debug!(target: "settings", "detect_system_proxy: failed to open registry key: {e}");
                return None;
            }
        };

        let proxy_enabled: u32 = settings.get_value("ProxyEnable").unwrap_or(0);
        if proxy_enabled != 1 {
            tracing::debug!(target: "settings", "detect_system_proxy: proxy disabled in registry");
            return None;
        }

        let proxy_server: String = match settings.get_value("ProxyServer") {
            Ok(val) => val,
            Err(e) => {
                tracing::debug!(target: "settings", "detect_system_proxy: failed to read ProxyServer: {e}");
                return None;
            }
        };

        let first_server = proxy_server.split(';').next().unwrap_or("").trim();
        if first_server.is_empty() {
            return None;
        }

        let url = if first_server.starts_with("http://") || first_server.starts_with("https://") {
            first_server.to_string()
        } else {
            format!("http://{first_server}")
        };
        tracing::info!(target: "settings", "detect_system_proxy: proxy configured = {url}");
        Some(url)
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}
