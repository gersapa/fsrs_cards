#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod profiles;
mod restore_media;
mod window_state;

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
    path: String,
    expect_media: String,
    is_folder: bool,
    expected_library_id: Option<String>,
) -> Result<backend::RestoreOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<backend::BackendState>();
        backend::restore(
            &app,
            &state,
            &path,
            &expect_media,
            is_folder,
            expected_library_id.as_deref(),
        )
    })
    .await
    .map_err(|error| format!("restore task failed: {error}"))?
}

#[tauri::command]
async fn choose_backup_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        app.dialog()
            .file()
            .blocking_pick_folder()
            .and_then(|file| file.into_path().ok())
            .map(|path| path.display().to_string())
    })
    .await
    .map_err(|error| format!("folder picker failed: {error}"))
}

#[tauri::command]
async fn choose_backup_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        app.dialog()
            .file()
            .add_filter("SQLite library", &["sqlite"])
            .blocking_pick_file()
            .and_then(|file| file.into_path().ok())
            .map(|path| path.display().to_string())
    })
    .await
    .map_err(|error| format!("backup picker failed: {error}"))
}

#[tauri::command]
async fn save_text_file(
    app: tauri::AppHandle,
    suggested_name: String,
    contents: String,
    filter_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let path = app
            .dialog()
            .file()
            .set_file_name(suggested_name)
            .add_filter(filter_name, &[extension.as_str()])
            .blocking_save_file()
            .and_then(|file| file.into_path().ok());
        let Some(path) = path else {
            return Ok(None);
        };
        std::fs::write(&path, contents)
            .map_err(|error| format!("could not save the file: {error}"))?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|error| format!("save dialog failed: {error}"))?
}

#[tauri::command]
async fn save_binary_begin(
    app: tauri::AppHandle,
    suggested_name: String,
    filter_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let path = app
            .dialog()
            .file()
            .set_file_name(suggested_name)
            .add_filter(filter_name, &[extension.as_str()])
            .blocking_save_file()
            .and_then(|file| file.into_path().ok());
        Ok(path.map(|path| path.display().to_string()))
    })
    .await
    .map_err(|error| format!("save dialog failed: {error}"))?
}

fn part_path(path: &std::path::Path) -> std::path::PathBuf {
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();
    path.with_file_name(format!("{file_name}.part"))
}

#[tauri::command]
async fn save_binary_chunk(path: String, chunk: Vec<u8>, append: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        let part = part_path(std::path::Path::new(&path));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true);
        if append {
            options.append(true);
        } else {
            options.truncate(true);
        }
        let file = options
            .open(&part)
            .map_err(|error| format!("could not save the file: {error}"))?;
        let mut writer = std::io::BufWriter::new(file);
        writer
            .write_all(&chunk)
            .map_err(|error| format!("could not save the file: {error}"))?;
        writer
            .flush()
            .map_err(|error| format!("could not save the file: {error}"))?;
        Ok(())
    })
    .await
    .map_err(|error| format!("save task failed: {error}"))?
}

#[tauri::command]
async fn save_binary_end(path: String, commit: bool) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = std::path::PathBuf::from(path);
        let part = part_path(&path);
        if !commit {
            let _ = std::fs::remove_file(&part);
            return Ok(None);
        }
        // Windows rename does not replace an existing target. The save dialog
        // already confirmed the overwrite, so remove the old file first.
        if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|error| format!("could not replace the existing file: {error}"))?;
        }
        std::fs::rename(&part, &path)
            .map_err(|error| format!("could not finish the save: {error}"))?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|error| format!("save task failed: {error}"))?
}

#[tauri::command]
fn profiles_list(app: tauri::AppHandle) -> Result<profiles::ProfilesList, String> {
    backend::list_profiles(&app)
}

#[tauri::command]
fn profile_create(app: tauri::AppHandle, name: String) -> Result<profiles::ProfileSummary, String> {
    backend::create_profile(&app, &name)
}

#[tauri::command]
fn profile_switch(app: tauri::AppHandle, profile_id: String) -> Result<(), String> {
    backend::switch_profile(&app, &profile_id)
}

#[tauri::command]
fn profile_show_picker(app: tauri::AppHandle) -> Result<(), String> {
    backend::show_profile_picker(&app)
}

#[tauri::command]
fn profile_sync_identity(
    app: tauri::AppHandle,
    profile_id: String,
    name: String,
    password_protected: bool,
) -> Result<(), String> {
    backend::sync_profile_identity(&app, &profile_id, &name, password_protected)
}

#[tauri::command]
fn profile_delete(
    app: tauri::AppHandle,
    profile_id: String,
    token: Option<String>,
) -> Result<Option<String>, String> {
    backend::delete_profile(&app, &profile_id, token.as_deref())
}

#[tauri::command]
fn profile_erase(
    app: tauri::AppHandle,
    profile_id: String,
    confirm_name: String,
) -> Result<(), String> {
    backend::erase_profile(&app, &profile_id, &confirm_name)
}

#[tauri::command]
fn profile_rename_inactive(
    app: tauri::AppHandle,
    profile_id: String,
    name: String,
) -> Result<profiles::ProfileSummary, String> {
    backend::rename_inactive_profile(&app, &profile_id, &name)
}

#[tauri::command]
fn profile_forget(app: tauri::AppHandle, profile_id: String) -> Result<(), String> {
    backend::forget_profile(&app, &profile_id)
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
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    window_state::observe(window.app_handle());
                }
                tauri::WindowEvent::CloseRequested { .. } => {
                    window_state::save_current(window.app_handle());
                }
                _ => {}
            }
        })
        .manage(backend::BackendState::new())
        .invoke_handler(tauri::generate_handler![
            backend_info,
            backend_restart,
            restore_backup,
            choose_backup_folder,
            choose_backup_file,
            save_text_file,
            save_binary_begin,
            save_binary_chunk,
            save_binary_end,
            profiles_list,
            profile_create,
            profile_switch,
            profile_show_picker,
            profile_sync_identity,
            profile_delete,
            profile_erase,
            profile_rename_inactive,
            profile_forget
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                window_state::restore_for_active_profile(app.handle());
                let _ = window.show();
                let _ = window.set_focus();
            }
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
