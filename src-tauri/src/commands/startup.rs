use std::sync::Mutex;
use tauri::State;

pub struct StartupArgs {
    pub args: Mutex<Vec<String>>,
}

#[tauri::command]
pub fn get_startup_args(state: State<StartupArgs>) -> Vec<String> {
    tracing::info!(target: "startup", "get_startup_args");
    state
        .args
        .lock()
        .unwrap_or_else(|e| {
            tracing::warn!(target: "startup", "get_startup_args: mutex poisoned, recovering");
            e.into_inner()
        })
        .clone()
}

pub fn collect_startup_args() -> Vec<String> {
    std::env::args().collect()
}
