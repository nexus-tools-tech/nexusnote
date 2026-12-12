mod commands;
mod core;
mod error;
mod log_state;
mod log_writer;
mod logging;

use core::cache::RenderCache;
use core::sandbox::WorkspaceRoot;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

use commands::startup::{collect_startup_args, StartupArgs};

#[cfg(feature = "standalone")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    run_with_builder(|builder| builder);
}

#[cfg(feature = "standalone")]
pub fn run_with_builder<F>(configure: F)
where
    F: FnOnce(tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry>,
{
    run_with_context(configure, tauri::generate_context!());
}

pub fn run_with_context<F>(configure: F, context: tauri::Context<tauri::Wry>)
where
    F: FnOnce(tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry>,
{
    let builder = configure(tauri::Builder::default());
    builder
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            tracing::info!(target: "single-instance", "Single instance callback received argv: {:?}", argv);
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.unminimize();
                let _ = main_window.show();
                let _ = main_window.set_focus();
            }
            let _ = app.emit("app-open", argv);
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .setup(|app| {
            // Clean up legacy md-editor.exe after update from v0.1.8 or earlier
            #[cfg(target_os = "windows")]
            {
                if let Ok(exe_path) = std::env::current_exe() {
                    if let Some(dir) = exe_path.parent() {
                        let legacy_exe = dir.join("md-editor.exe");
                        if legacy_exe.exists() {
                            if let Err(e) = std::fs::remove_file(&legacy_exe) {
                                tracing::warn!(target: "cleanup", "Failed to remove legacy md-editor.exe: {e}");
                            } else {
                                tracing::info!(target: "cleanup", "Successfully cleaned up legacy md-editor.exe");
                            }
                        }
                    }
                }
            }

            // Register deep link scheme (nexusnote://) for dev / portable runs (Windows & Linux).
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                if !commands::protocol::is_msix_packaged() {
                    if let Err(e) = app.deep_link().register_all() {
                        tracing::warn!(target: "deep-link", "register_all failed: {e}");
                    } else {
                        tracing::info!(target: "deep-link", "Registered deep link schemes for this executable");
                    }
                    // Explicitly ensure nexusnote scheme is registered
                    let _ = app.deep_link().register("nexusnote");
                } else {
                    tracing::info!(target: "deep-link", "MSIX container detected: deep-link protocols are managed by AppxManifest, skipping registry write");
                }
            }

            // On Windows, explicitly guarantee registry protocol entries without desktop icon flashing
            #[cfg(target_os = "windows")]
            {
                if !commands::protocol::is_msix_packaged() {
                    if let Err(e) = commands::protocol::register_windows_schemes(&["nexusnote"]) {
                        tracing::warn!(target: "protocol", "register_windows_schemes failed: {e}");
                    }
                }
            }

            let startup_args = collect_startup_args();
            app.manage(StartupArgs {
                args: Mutex::new(startup_args),
            });

            // Initialize secrets store for API key management
            {
                let data_dir = app.path().app_data_dir().map_err(|e| {
                    Box::new(std::io::Error::other(e.to_string()))
                })?;
                let secrets = commands::secrets::init_secrets_store(&data_dir);
                app.manage(std::sync::Mutex::new(secrets));
            }

            // Initialize logging system (get data dir from Tauri)
            let app_data_dir = app.path().app_data_dir().map_err(|e| {
                Box::new(std::io::Error::other(e.to_string()))
            })?;

            if !app_data_dir.exists() {
                std::fs::create_dir_all(&app_data_dir).ok();
            }

            // 初始化日志系统（持久化到 app_data_dir/logs/）
            // forget 保证日志写入线程在整个应用生命周期内存活
            std::mem::forget(logging::init(&app_data_dir));
            commands::crash_reporter::set_app_data_dir(app_data_dir.clone());
            commands::crash_reporter::install_native_crash_handler();

            let cache = RenderCache::new(&app_data_dir.join("render-cache.db")).map_err(|e| {
                Box::new(std::io::Error::other(e.to_string()))
            })?;
            app.manage(Mutex::new(cache));

            app.manage(WorkspaceRoot::default());

            // Initialize snapshot store for version history
            commands::snapshots::init_snapshot_store(&app_data_dir).map_err(|e| {
                Box::new(std::io::Error::other(e.to_string()))
            })?;

            // Initialize per-workspace LLM chat history (P0)
            commands::chat_history::init_chat_history_store(&app_data_dir).map_err(|e| {
                Box::new(std::io::Error::other(e.to_string()))
            })?;

            // Periodic render cache size-based pruning (every 10 minutes, 50MB cap).
            // Prevents unbounded SQLite growth during long editing sessions.
            {
                let app_handle = app.handle().clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(600));
                        if let Some(cache_state) = app_handle.try_state::<Mutex<RenderCache>>() {
                            if let Ok(cache) = cache_state.lock() {
                                match cache.prune_to_size(50 * 1024 * 1024) {
                                    Ok(count) if count > 0 => {
                                        tracing::info!(target: "cache", "Periodic cache prune: removed {} entries (50MB limit)", count);
                                    }
                                    Err(e) => {
                                        tracing::warn!(target: "cache", "Cache prune failed: {}", e);
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                });
            }

            // Window starts hidden (splash flow). If the webview fails to call show(),
            // reveal it after a short timeout (2.5s) so the app is never stuck invisible.
            if let Some(window) = app.get_webview_window("main") {
                let win_clone = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(2500));
                    match win_clone.is_visible() {
                        Ok(false) => {
                            tracing::warn!(target: "window", "Frontend did not show window within 2.5s, falling back to Rust-side reveal");
                            if let Err(e) = win_clone.maximize() {
                                tracing::warn!(target: "window", "Fallback maximize window failed: {e}");
                            }
                            if let Err(e) = win_clone.show() {
                                tracing::error!(target: "window", "Fallback show window failed: {e}");
                            }
                        }
                        Err(e) => tracing::warn!(target: "window", "Failed to query window visibility: {e}"),
                        Ok(true) => {}
                    }
                });
            }

            // Defer disk/database pruning to a background thread after startup (5s delay).
            // This ensures zero disk I/O contention and zero thread blocking during process launch.
            {
                let app_handle_bg = app.handle().clone();
                let doc_cache = app_data_dir.join("document-cache");
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));

                    // 1. Best-effort chat history quota enforcement
                    commands::chat_history::startup_prune_best_effort();

                    // 2. Prune expired render cache entries (>7 days)
                    if let Some(cache_state) = app_handle_bg.try_state::<std::sync::Mutex<RenderCache>>() {
                        if let Ok(cache) = cache_state.lock() {
                            if let Ok(count) = cache.prune_older_than(7) {
                                if count > 0 {
                                    tracing::info!(target: "cache", "Background pruned {} expired render cache entries (>7 days)", count);
                                }
                            }
                        }
                    }

                    // 3. Prune document render cache (PDF pages / image thumbnails)
                    if doc_cache.exists() {
                        if let Ok(removed) =
                            crate::core::documents::cache::prune_cache_dir(&doc_cache, 500 * 1024 * 1024)
                        {
                            if removed > 0 {
                                tracing::info!(target: "cache", "Background pruned {} document cache files", removed);
                            }
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fs::open_file,
            commands::fs::save_file,
            commands::fs::read_dir,
            commands::fs::read_file_chunk,
            commands::fs::read_file_chunk_text,
            commands::fs::show_in_folder,
            commands::fs::rename_path,
            commands::fs::delete_path,
            commands::fs::create_file,
            commands::fs::create_dir,
            commands::fs::duplicate_file,
            commands::documents::detect_document_kind,
            commands::documents::open_document,
            commands::documents::save_document,
            commands::documents::read_document_chunk,
            commands::documents::render_pdf_page,
            commands::documents::get_image_thumbnail,
            commands::documents::get_image_info,
            commands::documents::extract_document_text,
            commands::documents::extract_pdf_text,
            commands::watch::watch_path,
            commands::watch::unwatch_path,
            commands::watch::sync_open_file_watches,
            commands::watch::check_watched_files,
            commands::search::build_index,
            commands::search::search,
            commands::search::upsert_index,
            commands::search::remove_doc,
            commands::search::cleanup_index,
            commands::render::render_html,
            commands::export::export_file,
            commands::export::preview_export_html,
            commands::assets::import_asset,
            commands::cache::get_render_cache,
            commands::cache::set_render_cache,
            commands::cache::invalidate_render_cache,
            commands::cache::prune_render_cache,
            commands::cache::prune_render_cache_size,
            commands::cache::estimate_cache_size,
            commands::logging::write_log,
            commands::logging::write_logs,
            commands::logging::set_log_session_id,
            commands::logging::get_log_dir,
            commands::logging::open_log_dir,
            commands::logging::set_log_level,
            commands::logging::export_diagnostics,
            commands::crash_reporter::get_pending_crash_report,
            commands::crash_reporter::dismiss_pending_crash_report,
            commands::crash_reporter::send_crash_report,
            commands::crash_reporter::retry_pending_crash_reports,
            commands::snapshots::save_snapshot,
            commands::snapshots::list_snapshots,
            commands::snapshots::get_snapshot,
            commands::snapshots::delete_snapshot,
            commands::chat_history::chat_list_sessions,
            commands::chat_history::chat_get_session,
            commands::chat_history::chat_upsert_session,
            commands::chat_history::chat_delete_session,
            commands::chat_history::chat_rename_session,
            commands::chat_history::chat_clear_workspace,
            commands::chat_history::chat_search,
            commands::chat_history::chat_workspace_stats,
            commands::chat_history::chat_record_patch,
            commands::chat_history::chat_list_patches,
            commands::chat_history::chat_list_workspaces,
            commands::chat_history::chat_canonical_key,
            commands::chat_history::chat_export_markdown,
            commands::chat_history::chat_estimate_size,
            commands::chat_history::chat_prune,
            commands::os_info::get_os_info,
            commands::settings::get_system_proxy_url,
            commands::secrets::secrets_get,
            commands::secrets::secrets_set,
            commands::secrets::secrets_delete,
            commands::secrets::secrets_get_all,
            commands::secrets::secrets_has_all,
            commands::ai::ai_stream_chat,
            commands::ai::ai_stream_cancel,
            commands::ai_agent::ai_agent_chat,
            commands::ai_agent::ai_agent_cancel,
            commands::agent::agent_set_workspace_root,
            commands::agent::agent_get_workspace_root,
            commands::agent::agent_tool_execute,
            commands::agent::agent_tool_batch,
            commands::agent::agent_preview_patch,
            commands::agent::agent_restore_files,
            commands::agent::agent_revert_session,
            commands::file_association::is_default_markdown_handler,
            commands::file_association::register_as_default_markdown_handler,
            commands::startup::get_startup_args,
            commands::clipboard::read_clipboard_text,
        ])
        .run(context)
        .expect("error while running NexusNote");
}
