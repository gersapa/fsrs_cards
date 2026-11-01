#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;

use tauri::Manager;

#[tauri::command]
fn backend_info(state: tauri::State<'_, backend::BackendState>) -> backend::BackendInfo {
    state.snapshot()
}

#[tauri::command]
fn backend_restart(app: tauri::AppHandle) {
    backend::restart(&app);
}

#[tauri::command]
async fn restore_backup(
    app: tauri::AppHandle,
    name: String,
) -> Result<backend::RestoreOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<backend::BackendState>();
        backend::restore(&app, &state, &name)
    })
    .await
    .map_err(|error| format!("restore task failed: {error}"))?
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(backend::BackendState::new())
        .invoke_handler(tauri::generate_handler![
            backend_info,
            backend_restart,
            restore_backup
        ])
        .setup(|app| {
            backend::start_async(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building FSRS Cards")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                let state = app.state::<backend::BackendState>();
                backend::stop(&state);
            }
        });
}
