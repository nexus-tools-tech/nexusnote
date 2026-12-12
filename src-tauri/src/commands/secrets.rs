use keyring::Entry;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

/// API keys live exclusively in the OS credential store (Windows Credential Manager,
/// macOS Keychain, Linux Secret Service). Plain-text files are never used.
const KEYRING_SERVICE: &str = "com.nexusnote.app";
/// NexusEditor era bundle identifier — read + migrate on write/delete.
const LEGACY_NEXUSEDITOR_KEYRING_SERVICE: &str = "com.nexuseditor.app";
const LEGACY_KEYRING_SERVICE: &str = "nexusmark-ai";
const LEGACY_JSON: &str = "nexusmark-ai-keys.json";
const LEGACY_JSON_MIGRATED: &str = "nexusmark-ai-keys.json.migrated";

#[derive(Default)]
pub struct SecretsStore {
    migrated: bool,
}

fn keyring_entry(service: &str, account: &str) -> Result<Entry, String> {
    Entry::new(service, account).map_err(|e| format!("secrets:keychainAccess: {e}"))
}

fn read_keyring_service(service: &str, account: &str) -> Option<String> {
    let entry = keyring_entry(service, account).ok()?;
    match entry.get_password() {
        Ok(value) if !value.is_empty() => Some(value),
        Ok(_) => None,
        Err(keyring::Error::NoEntry) => None,
        Err(e) => {
            tracing::warn!(target: "secrets", "keychain read failed ({service}/{account}): {e}");
            None
        }
    }
}

fn write_keyring_service(service: &str, account: &str, password: &str) -> Result<(), String> {
    let entry = keyring_entry(service, account)?;
    entry
        .set_password(password)
        .map_err(|e| format!("secrets:keychainWrite: {e}"))?;

    match entry.get_password() {
        Ok(stored) if stored == password => Ok(()),
        Ok(_) => Err("secrets:keychainVerify".to_string()),
        Err(e) => Err(format!("secrets:keychainVerifyRead: {e}")),
    }
}

fn delete_keyring_service(service: &str, account: &str) -> Result<(), String> {
    let entry = keyring_entry(service, account)?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("secrets:keychainDelete: {e}")),
    }
}

fn is_supported_keyring_service(service: &str) -> bool {
    service == KEYRING_SERVICE
        || service == LEGACY_NEXUSEDITOR_KEYRING_SERVICE
        || service == LEGACY_KEYRING_SERVICE
}

fn read_keyring(account: &str) -> Option<String> {
    read_keyring_service(KEYRING_SERVICE, account)
        .or_else(|| read_keyring_service(LEGACY_NEXUSEDITOR_KEYRING_SERVICE, account))
        .or_else(|| read_keyring_service(LEGACY_KEYRING_SERVICE, account))
}

fn write_keyring(account: &str, password: &str) -> Result<(), String> {
    write_keyring_service(KEYRING_SERVICE, account, password)?;
    let _ = delete_keyring_service(LEGACY_NEXUSEDITOR_KEYRING_SERVICE, account);
    let _ = delete_keyring_service(LEGACY_KEYRING_SERVICE, account);
    Ok(())
}

fn delete_keyring(account: &str) -> Result<(), String> {
    delete_keyring_service(KEYRING_SERVICE, account)?;
    delete_keyring_service(LEGACY_NEXUSEDITOR_KEYRING_SERVICE, account)?;
    delete_keyring_service(LEGACY_KEYRING_SERVICE, account)
}

fn load_legacy_json(path: &PathBuf) -> HashMap<String, String> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

/// One-time import from legacy plain-text files into the OS keychain, then delete the files.
fn migrate_legacy_files(app_data_dir: &Path) -> Result<(), String> {
    let candidates = [
        app_data_dir.join(LEGACY_JSON),
        app_data_dir.join(LEGACY_JSON_MIGRATED),
    ];

    let mut imported = 0usize;
    for path in &candidates {
        if !path.exists() {
            continue;
        }
        let legacy = load_legacy_json(path);
        for (compound_key, value) in legacy {
            if value.is_empty() {
                continue;
            }
            let Some((service, account)) = compound_key.split_once('/') else {
                continue;
            };
            if !is_supported_keyring_service(service) {
                continue;
            }
            write_keyring(account, &value)?;
            imported += 1;
        }
        std::fs::remove_file(path).map_err(|e| format!("secrets:legacyDelete: {e}"))?;
    }

    if imported > 0 {
        tracing::info!(target: "secrets", "imported {imported} legacy keys into OS keychain");
    }
    Ok(())
}

fn ensure_migrated(store: &mut SecretsStore, app_data_dir: &Path) {
    if store.migrated {
        return;
    }
    if let Err(e) = migrate_legacy_files(app_data_dir) {
        tracing::warn!(target: "secrets", "legacy key import failed: {e}");
    }
    store.migrated = true;
}

fn app_data(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn write_secret(service: &str, account: &str, password: &str) -> Result<(), String> {
    if !is_supported_keyring_service(service) {
        return Err(format!("unsupported secrets service: {service}"));
    }
    write_keyring(account, password)
}

fn delete_secret(service: &str, account: &str) -> Result<(), String> {
    if !is_supported_keyring_service(service) {
        return Err(format!("unsupported secrets service: {service}"));
    }
    delete_keyring(account)
}

fn read_secret(service: &str, account: &str) -> Option<String> {
    if !is_supported_keyring_service(service) {
        return None;
    }
    read_keyring(account)
}

#[tauri::command]
pub fn secrets_get(
    state: tauri::State<'_, Mutex<SecretsStore>>,
    app: tauri::AppHandle,
    service: String,
    account: String,
) -> Option<String> {
    if let Ok(dir) = app_data(&app) {
        if let Ok(mut store) = state.lock() {
            ensure_migrated(&mut store, &dir);
        }
    }
    read_secret(&service, &account)
}

#[tauri::command]
pub fn secrets_set(
    state: tauri::State<'_, Mutex<SecretsStore>>,
    app: tauri::AppHandle,
    service: String,
    account: String,
    password: String,
) -> Result<(), String> {
    let data_dir = app_data(&app)?;
    if let Ok(mut store) = state.lock() {
        ensure_migrated(&mut store, &data_dir);
    }
    write_secret(&service, &account, &password)
}

#[tauri::command]
pub fn secrets_delete(
    state: tauri::State<'_, Mutex<SecretsStore>>,
    app: tauri::AppHandle,
    service: String,
    account: String,
) -> Result<(), String> {
    let data_dir = app_data(&app)?;
    if let Ok(mut store) = state.lock() {
        ensure_migrated(&mut store, &data_dir);
    }
    delete_secret(&service, &account)
}

#[tauri::command]
pub fn secrets_get_all(
    state: tauri::State<'_, Mutex<SecretsStore>>,
    app: tauri::AppHandle,
    service: String,
    accounts: Vec<String>,
) -> Vec<Option<String>> {
    if let Ok(dir) = app_data(&app) {
        if let Ok(mut store) = state.lock() {
            ensure_migrated(&mut store, &dir);
        }
    }
    accounts
        .iter()
        .map(|account| read_secret(&service, account))
        .collect()
}

#[tauri::command]
pub fn secrets_has_all(
    state: tauri::State<'_, Mutex<SecretsStore>>,
    app: tauri::AppHandle,
    service: String,
    accounts: Vec<String>,
) -> Vec<bool> {
    if let Ok(dir) = app_data(&app) {
        if let Ok(mut store) = state.lock() {
            ensure_migrated(&mut store, &dir);
        }
    }
    accounts
        .iter()
        .map(|account| read_secret(&service, account).is_some())
        .collect()
}

pub fn init_secrets_store(_app_data_dir: &PathBuf) -> SecretsStore {
    SecretsStore::default()
}

pub fn get_secret_for_account(account: &str) -> Option<String> {
    read_keyring(account)
}
