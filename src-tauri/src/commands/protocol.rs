//! Register the `nexusnote://` URL protocol on Windows.

#[cfg(target_os = "windows")]
pub fn is_msix_packaged() -> bool {
    // 1. Primary check: Win32 GetCurrentPackageFamilyName API (kernel32.dll)
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFamilyName(
            packageFamilyNameLength: *mut u32,
            packageFamilyName: *mut u16,
        ) -> i32;
    }

    let mut length: u32 = 0;
    // Calling with length = 0 returns ERROR_INSUFFICIENT_BUFFER (122) if inside a package,
    // or APPMODEL_ERROR_NO_PACKAGE (15700) if unpackaged.
    let status = unsafe { GetCurrentPackageFamilyName(&mut length, std::ptr::null_mut()) };
    const ERROR_INSUFFICIENT_BUFFER: i32 = 122;
    const ERROR_SUCCESS: i32 = 0;
    if status == ERROR_SUCCESS || status == ERROR_INSUFFICIENT_BUFFER {
        return true;
    }

    // 2. Secondary check: msix-store.flag adjacent to current executable
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            if parent.join("msix-store.flag").exists() {
                return true;
            }
        }
        // 3. Tertiary fallback check: WindowsApps directory path
        let exe_str = exe_path.to_string_lossy().to_lowercase();
        if exe_str.contains(r"\windowsapps\") {
            return true;
        }
    }

    false
}

#[cfg(not(target_os = "windows"))]
pub fn is_msix_packaged() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn register_windows_schemes(schemes: &[&str]) -> Result<(), String> {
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

    for &scheme in schemes {
        let subkey = format!(r"Software\Classes\{scheme}");
        let cmd_key = format!(r"{subkey}\shell\open\command");

        // Fast check: If already registered to this executable, DO NOT rewrite or notify.
        if let Some(existing_cmd) = reg_get_hkcu(&cmd_key, None) {
            if existing_cmd.trim().eq_ignore_ascii_case(command.trim()) {
                tracing::debug!(target: "protocol", "{scheme}:// already correctly registered to current exe");
                continue;
            }
        }

        reg_set_hkcu(&subkey, None, &format!("URL:{scheme} Protocol"))?;
        reg_set_hkcu(&subkey, Some("URL Protocol"), "")?;
        reg_set_hkcu(
            &format!(r"{subkey}\DefaultIcon"),
            None,
            &format!("{exe_str},0"),
        )?;
        reg_set_hkcu(&cmd_key, None, &command)?;
        tracing::info!(target: "protocol", "Registered {scheme}:// protocol in HKCU to {exe_str}");
    }

    // NOTE: We deliberately do NOT call SHChangeNotify(SHCNE_ASSOCCHANGED) on startup.
    // URL protocol schemes do not require assoc flush, and broadcasting SHCNE_ASSOCCHANGED
    // causes Windows Explorer to invalidate desktop icon caches and flicker icons white.
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn register_windows_schemes(_schemes: &[&str]) -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn reg_get_hkcu(subkey: &str, value_name: Option<&str>) -> Option<String> {
    const HKEY_CURRENT_USER: isize = 0x8000_0001u32 as i32 as isize;
    reg_get_internal(HKEY_CURRENT_USER, subkey, value_name)
}

#[cfg(target_os = "windows")]
pub fn reg_get_hkcr(subkey: &str, value_name: Option<&str>) -> Option<String> {
    const HKEY_CLASSES_ROOT: isize = 0x8000_0000u32 as i32 as isize;
    reg_get_internal(HKEY_CLASSES_ROOT, subkey, value_name)
}

#[cfg(target_os = "windows")]
fn reg_get_internal(root_key: isize, subkey: &str, value_name: Option<&str>) -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    const KEY_READ: u32 = 0x20019;
    const REG_SZ: u32 = 1;
    const REG_EXPAND_SZ: u32 = 2;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(
            hKey: isize,
            lpSubKey: *const u16,
            ulOptions: u32,
            samDesired: u32,
            phkResult: *mut isize,
        ) -> i32;
        fn RegQueryValueExW(
            hKey: isize,
            lpValueName: *const u16,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        fn RegCloseKey(hKey: isize) -> i32;
    }

    let subkey_w: Vec<u16> = OsStr::new(subkey)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut hkey: isize = 0;
    let res = unsafe { RegOpenKeyExW(root_key, subkey_w.as_ptr(), 0, KEY_READ, &mut hkey) };
    if res != 0 {
        return None;
    }

    let value_w: Option<Vec<u16>> = value_name.map(|v| {
        OsStr::new(v)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    });
    let value_ptr = value_w.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());

    let mut val_type: u32 = 0;
    let mut data_len: u32 = 0;
    let res = unsafe {
        RegQueryValueExW(
            hkey,
            value_ptr,
            std::ptr::null_mut(),
            &mut val_type,
            std::ptr::null_mut(),
            &mut data_len,
        )
    };
    if res != 0 || (val_type != REG_SZ && val_type != REG_EXPAND_SZ) || data_len == 0 {
        unsafe { RegCloseKey(hkey) };
        return None;
    }

    let mut buf = vec![0u8; data_len as usize + 2];
    let res = unsafe {
        RegQueryValueExW(
            hkey,
            value_ptr,
            std::ptr::null_mut(),
            &mut val_type,
            buf.as_mut_ptr(),
            &mut data_len,
        )
    };
    unsafe { RegCloseKey(hkey) };

    if res != 0 {
        return None;
    }

    let u16_slice = unsafe {
        std::slice::from_raw_parts(buf.as_ptr() as *const u16, (data_len as usize) / 2)
    };
    let len = u16_slice.iter().position(|&c| c == 0).unwrap_or(u16_slice.len());
    Some(String::from_utf16_lossy(&u16_slice[..len]))
}

#[cfg(target_os = "windows")]
pub fn reg_set_hkcu(subkey: &str, value_name: Option<&str>, data: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    const HKEY_CURRENT_USER: isize = 0x8000_0001u32 as i32 as isize;
    const REG_SZ: u32 = 1;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegCreateKeyW(hKey: isize, lpSubKey: *const u16, phkResult: *mut isize) -> i32;
        fn RegSetValueExW(
            hKey: isize,
            lpValueName: *const u16,
            Reserved: u32,
            dwType: u32,
            lpData: *const u8,
            cbData: u32,
        ) -> i32;
        fn RegCloseKey(hKey: isize) -> i32;
    }

    let subkey_w: Vec<u16> = OsStr::new(subkey)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut hkey: isize = 0;
    let res = unsafe { RegCreateKeyW(HKEY_CURRENT_USER, subkey_w.as_ptr(), &mut hkey) };
    if res != 0 {
        return Err(format!("RegCreateKeyW failed for {subkey}: error code {res}"));
    }

    let value_w: Option<Vec<u16>> = value_name.map(|v| {
        OsStr::new(v)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    });
    let value_ptr = value_w.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());

    let data_w: Vec<u16> = OsStr::new(data)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let data_bytes = unsafe {
        std::slice::from_raw_parts(data_w.as_ptr() as *const u8, data_w.len() * 2)
    };

    let set_res = unsafe {
        RegSetValueExW(
            hkey,
            value_ptr,
            0,
            REG_SZ,
            data_bytes.as_ptr(),
            data_bytes.len() as u32,
        )
    };
    unsafe { RegCloseKey(hkey) };

    if set_res != 0 {
        return Err(format!("RegSetValueExW failed for {subkey}: error code {set_res}"));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn notify_assoc_changed_nonblocking() {
    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(wEventId: i32, uFlags: u32, dwItem1: *const u8, dwItem2: *const u8);
    }
    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    const SHCNF_FLUSHNOWAIT: u32 = 0x2000;
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSHNOWAIT, std::ptr::null(), std::ptr::null());
    }
    tracing::info!(target: "protocol", "Broadcast SHChangeNotify SHCNE_ASSOCCHANGED (FLUSHNOWAIT)");
}
