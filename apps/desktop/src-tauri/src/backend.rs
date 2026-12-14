use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::profiles::{
    self, CommandProfileAdmin, ProfileAdmin, ProfileEntry, ProfileSummary, ProfilesList,
};
use crate::restore_media::{
    discard_blobs, install_blobs, live_blob_root, resolve_restore_source, rollback_blobs,
    stage_restore, MediaExpectation,
};

// The first launch after the media-library upgrade can copy many images.
const READY_TIMEOUT: Duration = Duration::from_secs(900);
const CORS_ORIGINS: &str = "http://tauri.localhost,https://tauri.localhost,tauri://localhost,\
     http://127.0.0.1:5173,http://localhost:5173";

fn cors_origins() -> String {
    // The dev launcher allocates a non-default Vite port, so the shell appends
    // that origin for `tauri dev`. Production launches leave this unset.
    let mut origins = String::from(CORS_ORIGINS);
    if let Ok(extra) = std::env::var("FSRS_DEV_CORS_ORIGIN") {
        let extra = extra.trim();
        if !extra.is_empty() {
            origins.push(',');
            origins.push_str(extra);
        }
    }
    origins
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendInfo {
    pub status: String,
    pub base_url: String,
    pub token: Option<String>,
    pub error: Option<String>,
    pub log_path: Option<String>,
    pub library_path: Option<String>,
    pub profile_id: Option<String>,
    pub profile_name: Option<String>,
    pub profiles_managed: bool,
}

impl BackendInfo {
    fn starting() -> Self {
        Self {
            status: "starting".into(),
            base_url: String::new(),
            token: None,
            error: None,
            log_path: None,
            library_path: None,
            profile_id: None,
            profile_name: None,
            profiles_managed: false,
        }
    }

    fn external(base_url: String, token: Option<String>) -> Self {
        Self {
            status: "ready".into(),
            base_url,
            token,
            error: None,
            log_path: None,
            library_path: None,
            profile_id: None,
            profile_name: None,
            profiles_managed: false,
        }
    }

    fn profiles(message: String) -> Self {
        Self {
            status: "profiles".into(),
            base_url: String::new(),
            token: None,
            error: Some(message),
            log_path: None,
            library_path: None,
            profile_id: None,
            profile_name: None,
            profiles_managed: true,
        }
    }

    fn ready(base_url: String, token: Option<String>, paths: &ProfilePaths) -> Self {
        Self {
            status: "ready".into(),
            base_url,
            token,
            error: None,
            log_path: Some(paths.log_path.display().to_string()),
            library_path: Some(paths.library.display().to_string()),
            profile_id: Some(paths.profile.id.clone()),
            profile_name: Some(paths.profile.name.clone()),
            profiles_managed: true,
        }
    }

    fn error(message: String) -> Self {
        Self {
            status: "error".into(),
            base_url: String::new(),
            token: None,
            error: Some(message),
            log_path: None,
            library_path: None,
            profile_id: None,
            profile_name: None,
            profiles_managed: true,
        }
    }

    fn error_paths(message: String, paths: &ProfilePaths) -> Self {
        Self {
            status: "error".into(),
            base_url: String::new(),
            token: None,
            error: Some(message),
            log_path: Some(paths.log_path.display().to_string()),
            library_path: Some(paths.library.display().to_string()),
            profile_id: Some(paths.profile.id.clone()),
            profile_name: Some(paths.profile.name.clone()),
            profiles_managed: true,
        }
    }
}

#[derive(Clone, Debug)]
pub struct ProfilePaths {
    pub profile: ProfileEntry,
    pub library: PathBuf,
    pub log_path: PathBuf,
    pub model_dir: PathBuf,
    pub pronunciation_model_dir: PathBuf,
    pub archive_dir: PathBuf,
}

struct Running {
    child: Child,
    stdin: Option<ChildStdin>,
}

pub struct BackendState {
    info: Mutex<BackendInfo>,
    running: Mutex<Option<Running>>,
    spawning: AtomicBool,
    restoring: AtomicBool,
    switching: AtomicBool,
}

impl BackendState {
    pub fn new() -> Self {
        Self {
            info: Mutex::new(BackendInfo::starting()),
            running: Mutex::new(None),
            spawning: AtomicBool::new(false),
            restoring: AtomicBool::new(false),
            switching: AtomicBool::new(false),
        }
    }

    pub fn snapshot(&self) -> BackendInfo {
        self.info.lock().unwrap().clone()
    }

    fn replace_info(&self, info: BackendInfo) {
        *self.info.lock().unwrap() = info;
    }

    fn set_running(&self, child: Child, stdin: Option<ChildStdin>) {
        *self.running.lock().unwrap() = Some(Running { child, stdin });
    }

    fn take_running(&self) -> Option<Running> {
        self.running.lock().unwrap().take()
    }
}

#[derive(Deserialize)]
struct SidecarEvent {
    event: String,
    port: Option<u16>,
    message: Option<String>,
}

pub fn start_async(app: AppHandle) {
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) {
        return;
    }
    if state.spawning.swap(true, Ordering::SeqCst) {
        return;
    }

    if !should_spawn() {
        let (base_url, token) = external_target();
        state.replace_info(BackendInfo::external(base_url, token));
        state.spawning.store(false, Ordering::SeqCst);
        return;
    }

    state.replace_info(BackendInfo::starting());
    std::thread::spawn(move || {
        let state = app.state::<BackendState>();
        let data = match app.path().app_local_data_dir() {
            Ok(data) => data,
            Err(error) => {
                state.replace_info(BackendInfo::error(format!(
                    "cannot resolve the app data directory: {error}"
                )));
                state.spawning.store(false, Ordering::SeqCst);
                return;
            }
        };
        let exe = match resolve_backend_exe(&app) {
            Ok(exe) => exe,
            Err(message) => {
                state.replace_info(BackendInfo::error(message));
                state.spawning.store(false, Ordering::SeqCst);
                return;
            }
        };
        let admin = CommandProfileAdmin::new(exe);
        let registry = match profiles::initialize(&data, &admin) {
            Ok(registry) => registry,
            Err(message) => {
                state.replace_info(BackendInfo::error(message));
                state.spawning.store(false, Ordering::SeqCst);
                return;
            }
        };
        if registry.active().is_none() {
            state.replace_info(BackendInfo::profiles(
                "Choose a profile to continue.".into(),
            ));
            state.spawning.store(false, Ordering::SeqCst);
            return;
        }
        match prepare_paths(&app) {
            Ok(paths) => {
                if let Err(message) = launch(&app, &state, &paths) {
                    state.replace_info(BackendInfo::error_paths(message, &paths));
                }
            }
            Err(message) => state.replace_info(BackendInfo::error(message)),
        }
        state.spawning.store(false, Ordering::SeqCst);
    });
}

pub fn restart(app: &AppHandle) {
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst)
        || state.spawning.load(Ordering::SeqCst)
        || state.switching.load(Ordering::SeqCst)
    {
        return;
    }
    stop(&state);
    start_async(app.clone());
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub restored: bool,
    pub backend_restarted: bool,
    pub message: String,
}

pub fn restore(
    app: &AppHandle,
    state: &BackendState,
    backup_path: &str,
    expect_media: &str,
    is_folder: bool,
    expected_library_id: Option<&str>,
) -> Result<RestoreOutcome, String> {
    if !should_spawn() {
        return Err("Restore is only available when the desktop manages the library.".into());
    }
    if state.switching.load(Ordering::SeqCst) {
        return Err("A profile change is in progress.".into());
    }
    if state.restoring.swap(true, Ordering::SeqCst) {
        return Err("A restore is already in progress.".into());
    }
    let result = restore_inner(
        app,
        state,
        backup_path,
        expect_media,
        is_folder,
        expected_library_id,
    );
    state.restoring.store(false, Ordering::SeqCst);
    result
}

fn restore_inner(
    app: &AppHandle,
    state: &BackendState,
    backup_path: &str,
    expect_media: &str,
    is_folder: bool,
    expected_library_id: Option<&str>,
) -> Result<RestoreOutcome, String> {
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }
    let expectation = MediaExpectation::parse(expect_media)?;

    let paths = prepare_paths(app)?;
    let library = paths.library.clone();
    let source = resolve_restore_source(
        &library,
        Path::new(backup_path),
        is_folder,
        expectation,
        expected_library_id,
    )?;
    if !library.is_file() {
        return Err("there is no current library to back up before restoring".into());
    }

    // Copy the selected pair before stopping the sidecar so a file that
    // changes or disappears after validation cannot leave a half-restore.
    let stage_dir = library
        .parent()
        .ok_or_else(|| "cannot resolve the library directory".to_string())?
        .join(format!("restore-stage-{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&stage_dir)
        .map_err(|error| format!("cannot create the restore staging folder: {error}"))?;
    let staged = match stage_restore(&source, &stage_dir) {
        Ok(staged) => staged,
        Err(message) => {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(format!(
                "Restore failed before changing the library ({message})."
            ));
        }
    };

    stop(state);

    let rollback_dir = library
        .parent()
        .ok_or_else(|| "cannot resolve the library directory".to_string())?
        .join(format!("restore-rollback-{}", Uuid::new_v4().simple()));
    if let Err(error) = fs::create_dir_all(&rollback_dir) {
        let _ = fs::remove_dir_all(&stage_dir);
        let relaunch = launch(app, state, &paths);
        return match relaunch {
            Ok(()) => Err(format!(
                "Restore failed before changing the library (cannot create the rollback directory: {error}); the library is running."
            )),
            Err(second) => {
                state.replace_info(BackendInfo::error_paths(
                    format!("cannot create the rollback directory: {error}; restart failed: {second}"),
                    &paths,
                ));
                Err(format!(
                    "Restore failed (cannot create the rollback directory: {error}); the backend could not restart ({second})."
                ))
            }
        };
    }
    if let Err(message) = copy_library_set(&library, &rollback_dir) {
        let _ = fs::remove_dir_all(&rollback_dir);
        let _ = fs::remove_dir_all(&stage_dir);
        let relaunch = launch(app, state, &paths);
        return match relaunch {
            Ok(()) => Err(format!(
                "Restore failed before changing the library ({message}); the library is running."
            )),
            Err(second) => {
                state.replace_info(BackendInfo::error_paths(
                    format!("{message}; restart failed: {second}"),
                    &paths,
                ));
                Err(format!(
                    "Restore failed ({message}); the backend could not restart ({second})."
                ))
            }
        };
    }

    let live_blobs = live_blob_root(&library);
    let old_blobs = if let (MediaExpectation::Current, Some(manifest), Some(blobs_root)) = (
        expectation,
        source.manifest_data.as_ref(),
        source.blobs_root.as_ref(),
    ) {
        match install_blobs(manifest, blobs_root, &live_blobs) {
            Ok(old) => old,
            Err(message) => {
                let _ = fs::remove_dir_all(&rollback_dir);
                let _ = fs::remove_dir_all(&stage_dir);
                let relaunch = launch(app, state, &paths);
                return match relaunch {
                    Ok(()) => Err(format!(
                        "Restore failed before replacing the library ({message}); the current library is running."
                    )),
                    Err(second) => {
                        state.replace_info(BackendInfo::error_paths(
                            format!("{message}; restart failed: {second}"),
                            &paths,
                        ));
                        Err(format!(
                            "Restore failed ({message}); the backend could not restart ({second})."
                        ))
                    }
                };
            }
        }
    } else {
        None
    };

    let replace_result = replace_library_with(&library, &staged);
    if let Err(message) = replace_result {
        let restore_result = restore_library_set(&rollback_dir, &library);
        if matches!(expectation, MediaExpectation::Current) {
            rollback_blobs(&live_blobs, &old_blobs);
        }
        let _ = fs::remove_dir_all(&stage_dir);
        if let Err(rollback_message) = restore_result {
            state.replace_info(BackendInfo::error_paths(
                format!("{message}; rollback failed: {rollback_message}"),
                &paths,
            ));
            return Err(format!(
                "Restore failed ({message}); rolling back failed ({rollback_message}). The rollback files remain in {}.",
                rollback_dir.display()
            ));
        }
        let relaunch = launch(app, state, &paths);
        let _ = fs::remove_dir_all(&rollback_dir);
        return match relaunch {
            Ok(()) => Err(format!(
                "Restore failed before replacing the library ({message}); the previous library is running."
            )),
            Err(second) => {
                state.replace_info(BackendInfo::error_paths(
                    format!("{message}; restart failed: {second}"),
                    &paths,
                ));
                Err(format!(
                    "Restore failed ({message}); the previous library could not be restarted ({second})."
                ))
            }
        };
    }

    match launch(app, state, &paths) {
        Ok(()) => {
            discard_blobs(&old_blobs);
            let _ = fs::remove_dir_all(&rollback_dir);
            let _ = fs::remove_dir_all(&stage_dir);
            Ok(RestoreOutcome {
                restored: true,
                backend_restarted: true,
                message: "Library restored.".into(),
            })
        }
        Err(first) => {
            let _ = remove_library_set(&library);
            let restore_result = restore_library_set(&rollback_dir, &library);
            if matches!(expectation, MediaExpectation::Current) {
                rollback_blobs(&live_blobs, &old_blobs);
            }
            if let Err(message) = restore_result {
                let _ = fs::remove_dir_all(&stage_dir);
                state.replace_info(BackendInfo::error_paths(message.clone(), &paths));
                return Err(format!(
                    "Restore failed ({first}); rolling back failed ({message}). The rollback files remain in {}.",
                    rollback_dir.display()
                ));
            }
            match launch(app, state, &paths) {
                Ok(()) => {
                    let _ = fs::remove_dir_all(&rollback_dir);
                    let _ = fs::remove_dir_all(&stage_dir);
                    Ok(RestoreOutcome {
                        restored: false,
                        backend_restarted: true,
                        message: format!(
                            "Restore failed ({first}); the previous library was restored."
                        ),
                    })
                }
                Err(second) => {
                    let _ = fs::remove_dir_all(&stage_dir);
                    state.replace_info(BackendInfo::error_paths(
                        format!("{first}; rollback also failed: {second}"),
                        &paths,
                    ));
                    Err(format!(
                        "Restore failed ({first}); the previous library could not restart ({second}). Rollback files remain in {}.",
                        rollback_dir.display()
                    ))
                }
            }
        }
    }
}

fn library_sidecar(library: &Path, suffix: &str) -> PathBuf {
    PathBuf::from(format!("{}-{}", library.display(), suffix))
}

fn media_library(library: &Path) -> PathBuf {
    let stem = library
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("library");
    library.with_file_name(format!("{stem}.media.sqlite"))
}

pub(crate) fn media_backup_for(backup: &Path) -> PathBuf {
    let stem = backup
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("library");
    backup.with_file_name(format!("{stem}.media.sqlite"))
}

fn main_library_files(library: &Path) -> Vec<PathBuf> {
    vec![
        library.to_path_buf(),
        library_sidecar(library, "wal"),
        library_sidecar(library, "shm"),
    ]
}

fn media_library_files(library: &Path) -> Vec<PathBuf> {
    let media = media_library(library);
    vec![
        media.clone(),
        library_sidecar(&media, "wal"),
        library_sidecar(&media, "shm"),
    ]
}

fn copy_library_set(library: &Path, destination: &Path) -> Result<(), String> {
    let mut files = main_library_files(library);
    files.extend(media_library_files(library));
    for path in files {
        if !path.exists() {
            continue;
        }
        let name = path
            .file_name()
            .ok_or_else(|| format!("cannot resolve {}", path.display()))?;
        fs::copy(&path, destination.join(name))
            .map_err(|error| format!("cannot copy {} for rollback: {error}", path.display()))?;
    }
    Ok(())
}

fn restore_library_set(source: &Path, library: &Path) -> Result<(), String> {
    remove_library_set(library)?;
    for entry in fs::read_dir(source).map_err(|error| {
        format!(
            "cannot read the rollback directory {}: {error}",
            source.display()
        )
    })? {
        let entry = entry.map_err(|error| format!("cannot read rollback entry: {error}"))?;
        let target = library
            .parent()
            .ok_or_else(|| "cannot resolve the library directory".to_string())?
            .join(entry.file_name());
        fs::copy(entry.path(), target)
            .map_err(|error| format!("cannot restore {}: {error}", entry.path().display()))?;
    }
    Ok(())
}

fn remove_library_files(paths: Vec<PathBuf>) -> Result<(), String> {
    for path in paths {
        match fs::remove_file(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!("cannot remove {}: {error}", path.display()));
            }
        }
    }
    Ok(())
}

fn remove_library_set(library: &Path) -> Result<(), String> {
    let mut files = main_library_files(library);
    files.extend(media_library_files(library));
    remove_library_files(files)
}

fn replace_library_with(library: &Path, backup: &Path) -> Result<(), String> {
    let media_backup = media_backup_for(backup);
    let has_media_backup = media_backup.is_file();
    remove_library_files(main_library_files(library))?;
    if has_media_backup {
        remove_library_files(media_library_files(library))?;
    }
    fs::copy(backup, library).map_err(|error| {
        format!(
            "cannot copy backup {} into place: {error}",
            backup.display()
        )
    })?;
    if has_media_backup {
        fs::copy(&media_backup, media_library(library)).map_err(|error| {
            format!(
                "cannot copy media backup {} into place: {error}",
                media_backup.display()
            )
        })?;
    }
    Ok(())
}

fn path_key(path: &Path) -> String {
    let text = path.to_string_lossy();
    if cfg!(windows) {
        text.to_ascii_lowercase()
    } else {
        text.into_owned()
    }
}

fn live_library_set(library: &Path) -> Vec<PathBuf> {
    let mut files = main_library_files(library);
    files.extend(media_library_files(library));
    files
        .into_iter()
        .filter_map(|path| path.canonicalize().ok())
        .collect()
}

pub(crate) fn validate_backup_path(library: &Path, raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() || raw.contains('\0') {
        return Err("invalid backup path".into());
    }
    let candidate = PathBuf::from(raw);
    if !candidate.is_absolute() {
        return Err("choose a backup file by its full path".into());
    }
    let canonical = candidate
        .canonicalize()
        .map_err(|error| format!("cannot access the backup: {error}"))?;
    if !canonical.is_file() {
        return Err("the selected backup is not a file".into());
    }
    let extension = canonical
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if !extension.eq_ignore_ascii_case("sqlite") {
        return Err("choose a .sqlite backup file".into());
    }
    let name = canonical
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if name.to_ascii_lowercase().ends_with(".media.sqlite") {
        return Err("choose the main library backup, not its media companion".into());
    }
    let key = path_key(&canonical);
    if live_library_set(library)
        .iter()
        .any(|path| path_key(path) == key)
    {
        return Err("choose a backup file, not a file in the open library".into());
    }
    Ok(canonical)
}

pub fn stop(state: &BackendState) {
    let Some(mut running) = state.take_running() else {
        return;
    };
    drop(running.stdin.take());

    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match running.child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = running.child.kill();
                    let _ = running.child.wait();
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break,
        }
    }
}

pub(crate) fn profiles_managed() -> bool {
    should_spawn()
}

fn should_spawn() -> bool {
    if std::env::var_os("FSRS_CARDS_API_URL").is_some() {
        return false;
    }
    if cfg!(debug_assertions) {
        return std::env::var("FSRS_CARDS_SPAWN_BACKEND").as_deref() == Ok("1");
    }
    true
}

fn external_target() -> (String, Option<String>) {
    match std::env::var("FSRS_CARDS_API_URL") {
        Ok(url) => (url, std::env::var("FSRS_CARDS_API_TOKEN").ok()),
        Err(_) => ("/api".into(), None),
    }
}

fn prepare_paths(app: &AppHandle) -> Result<ProfilePaths, String> {
    let data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("cannot resolve the app data directory: {error}"))?;
    let registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let profile = registry
        .active()
        .cloned()
        .ok_or_else(|| "No profile is active. Choose a profile.".to_string())?;
    let directory = profiles::profile_dir(&data, &profile.id);
    if !directory.is_dir() {
        return Err(format!(
            "The selected profile folder is missing: {}",
            directory.display()
        ));
    }
    let logs_dir = data.join("logs");
    fs::create_dir_all(&logs_dir)
        .map_err(|error| format!("cannot create {}: {error}", logs_dir.display()))?;
    let archive_dir = profiles::archive_dir(&data);
    fs::create_dir_all(&archive_dir)
        .map_err(|error| format!("cannot create {}: {error}", archive_dir.display()))?;
    let shared_model = profiles::models_dir(&data).join(profiles::EMBEDDING_MODEL_DIR);
    let profile_model = directory.join("models").join(profiles::EMBEDDING_MODEL_DIR);
    let model_dir = if shared_model.is_dir() {
        shared_model
    } else if profile_model.is_dir() {
        profile_model
    } else {
        shared_model
    };
    let shared_pronunciation = profiles::models_dir(&data).join("pronunciation");
    let profile_pronunciation = directory.join("models").join("pronunciation");
    let pronunciation_model_dir = if shared_pronunciation.is_dir() {
        shared_pronunciation
    } else if profile_pronunciation.is_dir() {
        profile_pronunciation
    } else {
        shared_pronunciation
    };
    Ok(ProfilePaths {
        library: profiles::library_path(&data, &profile.id),
        log_path: profiles::log_path(&data),
        model_dir,
        pronunciation_model_dir,
        archive_dir,
        profile,
    })
}

fn executable_name() -> &'static str {
    if cfg!(windows) {
        "fsrs-cards-api.exe"
    } else {
        "fsrs-cards-api"
    }
}

fn resolve_backend_exe(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(dir) = std::env::var_os("FSRS_CARDS_BACKEND_DIR") {
        candidates.push(PathBuf::from(dir).join(executable_name()));
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(
            resource_dir
                .join("backend-dist")
                .join("fsrs-cards-api")
                .join(executable_name()),
        );
        candidates.push(resource_dir.join("fsrs-cards-api").join(executable_name()));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(
                parent
                    .join("backend-dist")
                    .join("fsrs-cards-api")
                    .join(executable_name()),
            );
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("backend-dist")
            .join("fsrs-cards-api")
            .join(executable_name()),
    );

    candidates
        .iter()
        .find(|candidate| candidate.is_file())
        .cloned()
        .ok_or_else(|| {
            let tried = candidates
                .iter()
                .map(|candidate| candidate.display().to_string())
                .collect::<Vec<_>>()
                .join("; ");
            format!("the bundled backend executable was not found. Tried: {tried}")
        })
}

fn new_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn launch(app: &AppHandle, state: &BackendState, paths: &ProfilePaths) -> Result<(), String> {
    let exe = resolve_backend_exe(app)?;
    let token = new_token();

    let mut command = Command::new(&exe);
    command
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg("0")
        .env("LIBRARY_PATH", &paths.library)
        .env("APP_ENV", "production")
        .env("AUTH_MODE", "local")
        .env("FSRS_API_TOKEN", &token)
        .env("FSRS_PROFILE_NAME", &paths.profile.name)
        .env("FSRS_EMBEDDING_MODEL_DIR", &paths.model_dir)
        .env(
            "FSRS_PRONUNCIATION_MODEL_DIR",
            &paths.pronunciation_model_dir,
        )
        .env("FSRS_PROFILE_ARCHIVE_DIR", &paths.archive_dir)
        .env("CORS_ORIGINS", cors_origins())
        .env_remove("DATABASE_URL")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("cannot start {}: {error}", exe.display()))?;
    let stdin = child.stdin.take();
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "backend stdout was not piped".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "backend stderr was not piped".to_string())?;

    let (sender, receiver) = mpsc::channel::<Result<u16, String>>();
    spawn_stdout_reader(stdout, paths.log_path.clone(), sender);
    spawn_stderr_reader(stderr, paths.log_path.clone());

    match receiver.recv_timeout(READY_TIMEOUT) {
        Ok(Ok(port)) => {
            state.set_running(child, stdin);
            state.replace_info(BackendInfo::ready(
                format!("http://127.0.0.1:{port}"),
                Some(token),
                paths,
            ));
            Ok(())
        }
        Ok(Err(message)) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(message)
        }
        Err(mpsc::RecvTimeoutError::Timeout) => {
            let _ = child.kill();
            let _ = child.wait();
            Err("the backend did not become ready within 60 seconds".into())
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            let _ = child.kill();
            let _ = child.wait();
            Err("the backend exited before it was ready".into())
        }
    }
}

fn spawn_stdout_reader(
    stdout: std::process::ChildStdout,
    log_path: PathBuf,
    sender: mpsc::Sender<Result<u16, String>>,
) {
    std::thread::spawn(move || {
        let mut announced = false;
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else {
                break;
            };
            append_log(&log_path, &line);
            if announced {
                continue;
            }
            if let Ok(event) = serde_json::from_str::<SidecarEvent>(&line) {
                match event.event.as_str() {
                    "ready" => {
                        announced = true;
                        let result = event.port.map_or_else(
                            || Err("the backend ready event had no port".to_string()),
                            Ok,
                        );
                        let _ = sender.send(result);
                    }
                    "error" => {
                        announced = true;
                        let _ = sender.send(Err(event
                            .message
                            .unwrap_or_else(|| "the backend failed to start".into())));
                    }
                    _ => {}
                }
            }
        }
        if !announced {
            let _ = sender.send(Err("the backend exited before it was ready".into()));
        }
    });
}

fn spawn_stderr_reader(stderr: std::process::ChildStderr, log_path: PathBuf) {
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines() {
            let Ok(line) = line else {
                break;
            };
            append_log(&log_path, &line);
        }
    });
}

fn append_log(path: &Path, line: &str) {
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map_err(|error| format!("cannot resolve the app data directory: {error}"))
}

fn ensure_managed() -> Result<(), String> {
    if should_spawn() {
        Ok(())
    } else {
        Err("Profiles are only available when the desktop manages the library.".into())
    }
}

pub fn list_profiles(app: &AppHandle) -> Result<ProfilesList, String> {
    ensure_managed()?;
    let data = app_data_dir(app)?;
    let registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    Ok(profiles::summarize(&data, &registry))
}

pub fn create_profile(app: &AppHandle, name: &str) -> Result<ProfileSummary, String> {
    ensure_managed()?;
    let data = app_data_dir(app)?;
    let mut registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let name = profiles::validate_name(name)?;
    if registry
        .profiles
        .iter()
        .any(|profile| profile.name.eq_ignore_ascii_case(&name))
    {
        return Err("A profile with that name already exists.".into());
    }
    let id = Uuid::new_v4().to_string();
    let directory = profiles::profile_dir(&data, &id);
    fs::create_dir_all(&directory)
        .map_err(|error| format!("cannot create the profile folder: {error}"))?;
    let now = profiles::now_unix();
    let entry = ProfileEntry {
        id,
        name,
        created_at: now,
        last_used_at: now,
        password_protected: false,
        legacy_default: false,
    };
    registry.profiles.push(entry.clone());
    if let Err(message) = profiles::save(&data, &registry) {
        let _ = fs::remove_dir_all(&directory);
        return Err(message);
    }
    Ok(profiles::summary_for(
        &data,
        &registry.active_profile_id,
        &entry,
    ))
}

pub fn switch_profile(app: &AppHandle, profile_id: &str) -> Result<(), String> {
    ensure_managed()?;
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) {
        return Err("A restore is in progress.".into());
    }
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }
    if state.switching.swap(true, Ordering::SeqCst) {
        return Err("A profile change is already in progress.".into());
    }
    let result = switch_profile_inner(app, &state, profile_id);
    state.switching.store(false, Ordering::SeqCst);
    result
}

fn switch_profile_inner(
    app: &AppHandle,
    state: &BackendState,
    profile_id: &str,
) -> Result<(), String> {
    let data = app_data_dir(app)?;
    let mut registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let target = registry
        .find(profile_id)
        .cloned()
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    let directory = profiles::profile_dir(&data, &target.id);
    if !directory.is_dir() {
        return Err(format!(
            "The profile folder is missing: {}",
            directory.display()
        ));
    }
    if registry.active_profile_id.as_deref() == Some(profile_id) {
        return Ok(());
    }
    crate::window_state::save_current(app);
    let now = profiles::now_unix();
    if let Some(entry) = registry.find_mut(profile_id) {
        entry.last_used_at = now;
    }
    registry.active_profile_id = Some(profile_id.to_string());
    profiles::save(&data, &registry)?;
    crate::window_state::restore_for_active_profile(app);
    stop(state);
    start_async(app.clone());
    Ok(())
}

pub fn show_profile_picker(app: &AppHandle) -> Result<(), String> {
    ensure_managed()?;
    let data = app_data_dir(app)?;
    let mut registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    crate::window_state::save_current(app);
    registry.active_profile_id = None;
    profiles::save(&data, &registry)?;
    let state = app.state::<BackendState>();
    stop(&state);
    state.replace_info(BackendInfo::profiles(
        "Choose a profile to continue.".into(),
    ));
    Ok(())
}

pub fn sync_profile_identity(
    app: &AppHandle,
    profile_id: &str,
    name: &str,
    password_protected: bool,
) -> Result<(), String> {
    let data = app_data_dir(app)?;
    let mut registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let name = profiles::validate_name(name)?;
    if registry
        .profiles
        .iter()
        .any(|profile| profile.id != profile_id && profile.name.eq_ignore_ascii_case(&name))
    {
        return Err("A profile with that name already exists.".into());
    }
    let entry = registry
        .find_mut(profile_id)
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    if !profiles::apply_identity(entry, &name, password_protected) {
        return Ok(());
    }
    profiles::save(&data, &registry)
}

#[derive(Debug, PartialEq, Eq)]
struct RemovalOutcome {
    archive_path: Option<String>,
    removed_was_active: bool,
    replacement_created: bool,
}

fn apply_profile_removal<P, R, S>(
    data: &Path,
    registry: profiles::Registry,
    removed_id: &str,
    directory: Option<&Path>,
    prepare: P,
    remove: R,
    save_registry: S,
) -> Result<RemovalOutcome, String>
where
    P: FnOnce() -> Result<Option<String>, String>,
    R: FnOnce(&Path) -> Result<(), String>,
    S: Fn(&Path, &profiles::Registry) -> Result<(), String>,
{
    let archive_path = prepare()?;
    let plan = profiles::plan_removal(
        registry,
        removed_id,
        Uuid::new_v4().to_string(),
        profiles::now_unix(),
    )?;
    let replacement_dir = plan
        .replacement
        .as_ref()
        .map(|replacement| profiles::profile_dir(data, &replacement.id));
    if let Some(path) = replacement_dir.as_deref() {
        fs::create_dir_all(path)
            .map_err(|error| format!("cannot create the replacement profile folder: {error}"))?;
    }
    if let Some(directory) = directory {
        if let Err(message) = remove(directory) {
            if let Some(path) = replacement_dir.as_deref() {
                let _ = fs::remove_dir_all(path);
            }
            return Err(message);
        }
    }
    let mut last_error = None;
    for attempt in 0..2 {
        match save_registry(data, &plan.registry) {
            Ok(()) => {
                return Ok(RemovalOutcome {
                    archive_path,
                    removed_was_active: plan.removed_was_active,
                    replacement_created: plan.replacement.is_some(),
                });
            }
            Err(error) => {
                last_error = Some(error);
                if attempt == 0 {
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
        }
    }
    if let Some(path) = replacement_dir.as_deref() {
        let _ = fs::remove_dir_all(path);
    }
    Err(last_error.unwrap_or_else(|| "cannot save the profile registry".to_string()))
}

fn finish_profile_removal<P>(
    app: &AppHandle,
    data: &Path,
    registry: profiles::Registry,
    removed_id: &str,
    directory: Option<&Path>,
    prepare: P,
) -> Result<RemovalOutcome, String>
where
    P: FnOnce() -> Result<Option<String>, String>,
{
    let removed_was_active = registry.active_profile_id.as_deref() == Some(removed_id);
    let outcome = apply_profile_removal(
        data,
        registry,
        removed_id,
        directory,
        prepare,
        profiles::remove_profile_dir,
        profiles::save,
    );
    if outcome.is_ok() {
        crate::window_state::forget_profile(app, removed_id);
    }
    match &outcome {
        Ok(outcome) if outcome.removed_was_active || outcome.replacement_created => {
            crate::window_state::restore_for_active_profile(app);
            start_async(app.clone());
        }
        Err(_) if removed_was_active && directory.is_some() => {
            start_async(app.clone());
        }
        _ => {}
    }
    outcome
}

pub fn delete_profile(
    app: &AppHandle,
    profile_id: &str,
    token: Option<&str>,
) -> Result<Option<String>, String> {
    ensure_managed()?;
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) {
        return Err("A restore is in progress.".into());
    }
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }
    if state.switching.swap(true, Ordering::SeqCst) {
        return Err("A profile change is already in progress.".into());
    }
    let result = delete_profile_inner(app, &state, profile_id, token);
    state.switching.store(false, Ordering::SeqCst);
    result
}

fn delete_profile_inner(
    app: &AppHandle,
    state: &BackendState,
    profile_id: &str,
    token: Option<&str>,
) -> Result<Option<String>, String> {
    let data = app_data_dir(app)?;
    let registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let entry = registry
        .find(profile_id)
        .cloned()
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    let directory = profiles::profile_dir(&data, &entry.id);
    let library = profiles::library_path(&data, &entry.id);
    let active = registry.active_profile_id.as_deref() == Some(profile_id);
    let mut archive_path: Option<String> = None;

    if active {
        let token = token.ok_or_else(|| {
            "Deleting this profile requires the final backup authorization.".to_string()
        })?;
        let authorization = profiles::read_delete_authorization(&directory, profiles::now_unix())?;
        profiles::validate_delete_authorization(&authorization, token, &directory)?;
        archive_path = Some(authorization.archive_path);
        stop(state);
    }

    let prepare_app = app.clone();
    let prepare_data = data.clone();
    let prepare_directory = directory.clone();
    let prepare_library = library.clone();
    let prepare_entry_id = entry.id.clone();
    let prepare = move || {
        if active {
            return Ok(archive_path.clone());
        }
        if !prepare_directory.is_dir() {
            return Err(format!(
                "The profile folder is missing: {}",
                prepare_directory.display()
            ));
        }
        let archive_dir = profiles::archive_dir(&prepare_data);
        if !prepare_library.is_file() {
            return Ok(None);
        }
        let admin = CommandProfileAdmin::new(resolve_backend_exe(&prepare_app)?);
        if admin
            .lock_state(&prepare_library)
            .map_err(|message| format!("cannot check the profile password: {message}"))?
        {
            return Err("Open and unlock this profile before deleting it.".into());
        }
        fs::create_dir_all(&archive_dir)
            .map_err(|error| format!("cannot create {}: {error}", archive_dir.display()))?;
        let destination = archive_dir.join(format!(
            "profile-{}-{}",
            prepare_entry_id,
            profiles::now_unix()
        ));
        admin
            .export(&prepare_library, &destination)
            .map_err(|message| format!("cannot write the final backup: {message}"))?;
        Ok(Some(destination.display().to_string()))
    };

    let outcome =
        finish_profile_removal(app, &data, registry, profile_id, Some(&directory), prepare)?;
    Ok(outcome.archive_path)
}

pub fn erase_profile(app: &AppHandle, profile_id: &str, confirm_name: &str) -> Result<(), String> {
    ensure_managed()?;
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) {
        return Err("A restore is in progress.".into());
    }
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }
    if state.switching.swap(true, Ordering::SeqCst) {
        return Err("A profile change is already in progress.".into());
    }
    let result = erase_profile_inner(app, &state, profile_id, confirm_name);
    state.switching.store(false, Ordering::SeqCst);
    result
}

fn erase_profile_inner(
    app: &AppHandle,
    state: &BackendState,
    profile_id: &str,
    confirm_name: &str,
) -> Result<(), String> {
    let data = app_data_dir(app)?;
    let registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let entry = registry
        .find(profile_id)
        .cloned()
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    if entry.name != confirm_name.trim() {
        return Err("Type the profile name exactly to erase it.".into());
    }
    let directory = profiles::profile_dir(&data, &entry.id);
    let active = registry.active_profile_id.as_deref() == Some(profile_id);
    if active {
        stop(state);
    }
    finish_profile_removal(app, &data, registry, profile_id, Some(&directory), || {
        Ok(None)
    })?;
    Ok(())
}

pub fn rename_inactive_profile(
    app: &AppHandle,
    profile_id: &str,
    name: &str,
) -> Result<ProfileSummary, String> {
    ensure_managed()?;
    let data = app_data_dir(app)?;
    let mut registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let entry = registry
        .find(profile_id)
        .cloned()
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    if registry.active_profile_id.as_deref() == Some(profile_id) {
        return Err("The active profile is renamed through the app.".into());
    }
    let name = profiles::validate_name(name)?;
    if registry
        .profiles
        .iter()
        .any(|profile| profile.id != profile_id && profile.name.eq_ignore_ascii_case(&name))
    {
        return Err("A profile with that name already exists.".into());
    }
    let library = profiles::library_path(&data, &entry.id);
    if library.is_file() {
        let admin = CommandProfileAdmin::new(resolve_backend_exe(app)?);
        if admin
            .lock_state(&library)
            .map_err(|message| format!("cannot check the profile password: {message}"))?
        {
            return Err("Open and unlock this profile before renaming it.".into());
        }
        admin
            .rename(&library, &name)
            .map_err(|message| format!("cannot rename the profile: {message}"))?;
    }
    let active = registry.active_profile_id.clone();
    let summary = {
        let profile = registry
            .find_mut(profile_id)
            .ok_or_else(|| "That profile does not exist.".to_string())?;
        profile.name = name;
        profiles::summary_for(&data, &active, profile)
    };
    profiles::save(&data, &registry)?;
    Ok(summary)
}

pub fn forget_profile(app: &AppHandle, profile_id: &str) -> Result<(), String> {
    ensure_managed()?;
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) {
        return Err("A restore is in progress.".into());
    }
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }
    if state.switching.swap(true, Ordering::SeqCst) {
        return Err("A profile change is already in progress.".into());
    }
    let result = forget_profile_inner(app, profile_id);
    state.switching.store(false, Ordering::SeqCst);
    result
}

fn forget_profile_inner(app: &AppHandle, profile_id: &str) -> Result<(), String> {
    let data = app_data_dir(app)?;
    let registry =
        profiles::load(&data)?.ok_or_else(|| "The profile registry is missing.".to_string())?;
    let entry = registry
        .find(profile_id)
        .cloned()
        .ok_or_else(|| "That profile does not exist.".to_string())?;
    let directory = profiles::profile_dir(&data, &entry.id);
    if directory.is_dir() {
        return Err("The profile folder still exists; open it to delete the profile.".into());
    }
    finish_profile_removal(app, &data, registry, profile_id, None, || Ok(None))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ready_events() {
        let event: SidecarEvent =
            serde_json::from_str(r#"{"event":"ready","port":43123,"pid":1}"#).unwrap();
        assert_eq!(event.event, "ready");
        assert_eq!(event.port, Some(43123));
    }

    #[test]
    fn parses_error_events() {
        let event: SidecarEvent =
            serde_json::from_str(r#"{"event":"error","message":"schema too new"}"#).unwrap();
        assert_eq!(event.event, "error");
        assert_eq!(event.message.as_deref(), Some("schema too new"));
    }

    #[test]
    fn ignores_unrelated_lines() {
        assert!(serde_json::from_str::<SidecarEvent>("not json").is_err());
    }

    fn temp_dir() -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("fsrs-backend-test-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn profile_entry(name: &str, id: &str) -> ProfileEntry {
        ProfileEntry {
            id: id.to_string(),
            name: name.to_string(),
            created_at: 1,
            last_used_at: 1,
            password_protected: false,
            legacy_default: false,
        }
    }

    fn registry_with(profiles: Vec<ProfileEntry>, active: Option<&str>) -> profiles::Registry {
        profiles::Registry {
            version: profiles::REGISTRY_VERSION,
            active_profile_id: active.map(str::to_string),
            profiles,
        }
    }

    #[test]
    fn completing_a_removal_that_empties_the_registry_creates_an_active_default() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let directory = profiles::profile_dir(&data, &id);
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join("library.sqlite"), b"old").unwrap();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();

        let outcome = apply_profile_removal(
            &data,
            registry,
            &id,
            Some(&directory),
            || Ok(Some("archive".into())),
            profiles::remove_profile_dir,
            profiles::save,
        )
        .unwrap();

        assert_eq!(outcome.archive_path.as_deref(), Some("archive"));
        assert!(outcome.removed_was_active);
        assert!(outcome.replacement_created);
        assert!(!directory.exists());
        let loaded = profiles::load(&data).unwrap().unwrap();
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.profiles[0].name, "Default");
        assert_eq!(
            loaded.active_profile_id.as_deref(),
            Some(loaded.profiles[0].id.as_str())
        );
        assert!(profiles::profile_dir(&data, &loaded.profiles[0].id).is_dir());
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn forgetting_the_last_profile_creates_a_default_without_removing_a_folder() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();

        let outcome = apply_profile_removal(
            &data,
            registry,
            &id,
            None,
            || Ok(None),
            |_: &Path| -> Result<(), String> { panic!("no folder to remove") },
            profiles::save,
        )
        .unwrap();

        assert!(outcome.replacement_created);
        let loaded = profiles::load(&data).unwrap().unwrap();
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.profiles[0].name, "Default");
        assert!(profiles::profile_dir(&data, &loaded.profiles[0].id).is_dir());
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn removal_of_one_of_several_keeps_the_registry_and_folders() {
        let data = temp_dir();
        let active = Uuid::new_v4().to_string();
        let removed = Uuid::new_v4().to_string();
        fs::create_dir_all(profiles::profile_dir(&data, &active)).unwrap();
        fs::create_dir_all(profiles::profile_dir(&data, &removed)).unwrap();
        let registry = registry_with(
            vec![
                profile_entry("Active", &active),
                profile_entry("Removed", &removed),
            ],
            Some(&active),
        );
        profiles::save(&data, &registry).unwrap();

        let outcome = apply_profile_removal(
            &data,
            registry,
            &removed,
            Some(&profiles::profile_dir(&data, &removed)),
            || Ok(None),
            profiles::remove_profile_dir,
            profiles::save,
        )
        .unwrap();

        assert!(!outcome.removed_was_active);
        assert!(!outcome.replacement_created);
        assert!(profiles::profile_dir(&data, &active).is_dir());
        assert!(!profiles::profile_dir(&data, &removed).exists());
        let loaded = profiles::load(&data).unwrap().unwrap();
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.active_profile_id.as_deref(), Some(active.as_str()));
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn archive_failure_leaves_the_folder_and_registry_untouched() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let directory = profiles::profile_dir(&data, &id);
        fs::create_dir_all(&directory).unwrap();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();

        let result = apply_profile_removal(
            &data,
            registry.clone(),
            &id,
            Some(&directory),
            || Err("archive failed".into()),
            |_: &Path| -> Result<(), String> { panic!("must not remove") },
            |_: &Path, _: &profiles::Registry| -> Result<(), String> { panic!("must not save") },
        );

        assert!(result.is_err());
        assert!(directory.is_dir());
        assert_eq!(profiles::load(&data).unwrap().unwrap(), registry);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn folder_removal_failure_keeps_the_registry_entry() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let directory = profiles::profile_dir(&data, &id);
        fs::create_dir_all(&directory).unwrap();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();

        let result = apply_profile_removal(
            &data,
            registry.clone(),
            &id,
            Some(&directory),
            || Ok(None),
            |_: &Path| -> Result<(), String> { Err("folder is busy".into()) },
            profiles::save,
        );

        assert!(result.is_err());
        assert!(directory.is_dir());
        assert_eq!(profiles::load(&data).unwrap().unwrap(), registry);
        assert_eq!(
            fs::read_dir(profiles::profiles_root(&data))
                .unwrap()
                .count(),
            1
        );
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn replacement_folder_creation_failure_keeps_the_registry_entry() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();
        fs::write(profiles::profiles_root(&data), b"not a directory").unwrap();

        let result = apply_profile_removal(
            &data,
            registry.clone(),
            &id,
            None,
            || Ok(None),
            |_: &Path| -> Result<(), String> { panic!("must not remove") },
            |_: &Path, _: &profiles::Registry| -> Result<(), String> { panic!("must not save") },
        );

        assert!(result.is_err());
        assert_eq!(profiles::load(&data).unwrap().unwrap(), registry);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn removal_save_failure_retries_once_and_reports() {
        let data = temp_dir();
        let id = Uuid::new_v4().to_string();
        let directory = profiles::profile_dir(&data, &id);
        fs::create_dir_all(&directory).unwrap();
        let registry = registry_with(vec![profile_entry("Old", &id)], Some(&id));
        profiles::save(&data, &registry).unwrap();
        let calls = std::sync::atomic::AtomicUsize::new(0);

        let result = apply_profile_removal(
            &data,
            registry.clone(),
            &id,
            Some(&directory),
            || Ok(None),
            profiles::remove_profile_dir,
            |_: &Path, _: &profiles::Registry| -> Result<(), String> {
                calls.fetch_add(1, Ordering::SeqCst);
                Err("disk is read-only".into())
            },
        );

        assert!(result.is_err());
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        assert_eq!(profiles::load(&data).unwrap().unwrap(), registry);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn validates_absolute_backup_paths_outside_the_live_set() {
        let root = temp_dir();
        let library = root.join("library.sqlite");
        let media = media_library(&library);
        let wal = library_sidecar(&library, "wal");
        fs::write(&library, b"main").unwrap();
        fs::write(&media, b"media").unwrap();
        fs::write(&wal, b"wal").unwrap();
        let backups = root.join("backups");
        fs::create_dir_all(&backups).unwrap();
        let name = "library-20261031-090000-manual.sqlite";
        let backup = backups.join(name);
        fs::write(&backup, b"db").unwrap();

        let resolved = validate_backup_path(&library, backup.to_str().unwrap()).unwrap();
        assert_eq!(resolved, backup.canonicalize().unwrap());

        for invalid in [
            String::new(),
            "relative.sqlite".to_string(),
            format!("{}.txt", backup.display()),
            media.to_str().unwrap().to_string(),
            wal.to_str().unwrap().to_string(),
            backup
                .with_file_name("library-x.media.sqlite")
                .to_str()
                .unwrap()
                .to_string(),
            library.to_str().unwrap().to_string(),
        ] {
            assert!(
                validate_backup_path(&library, &invalid).is_err(),
                "{invalid}"
            );
        }

        let case_variant = library.to_string_lossy().to_uppercase();
        assert!(validate_backup_path(&library, &case_variant).is_err());
        assert!(validate_backup_path(&library, backups.to_str().unwrap()).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_and_restores_the_library_set() {
        let root = temp_dir();
        let library = root.join("library.sqlite");
        let media = media_library(&library);
        let wal = library_sidecar(&library, "wal");
        let shm = library_sidecar(&library, "shm");
        fs::write(&library, b"main").unwrap();
        fs::write(&wal, b"wal").unwrap();
        fs::write(&shm, b"shm").unwrap();
        fs::write(&media, b"media").unwrap();
        let rollback = root.join("rollback");
        fs::create_dir_all(&rollback).unwrap();

        copy_library_set(&library, &rollback).unwrap();
        remove_library_set(&library).unwrap();
        assert!(!library.exists());
        assert!(!media.exists());
        fs::write(&library, b"replacement").unwrap();
        fs::write(&media, b"replacement-media").unwrap();

        restore_library_set(&rollback, &library).unwrap();
        assert_eq!(fs::read(&library).unwrap(), b"main");
        assert_eq!(fs::read(&wal).unwrap(), b"wal");
        assert_eq!(fs::read(&shm).unwrap(), b"shm");
        assert_eq!(fs::read(&media).unwrap(), b"media");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn restores_a_paired_media_backup() {
        let root = temp_dir();
        let library = root.join("library.sqlite");
        let media = media_library(&library);
        let backups = root.join("backups");
        fs::create_dir_all(&backups).unwrap();
        let backup = backups.join("library-20261031-090000-manual.sqlite");
        let media_backup = media_backup_for(&backup);
        fs::write(&backup, b"backup-main").unwrap();
        fs::write(&media_backup, b"backup-media").unwrap();
        fs::write(&library, b"current-main").unwrap();
        fs::write(&media, b"current-media").unwrap();

        replace_library_with(&library, &backup).unwrap();
        assert_eq!(fs::read(&library).unwrap(), b"backup-main");
        assert_eq!(fs::read(&media).unwrap(), b"backup-media");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_media_backup_preserves_the_current_companion() {
        let root = temp_dir();
        let library = root.join("library.sqlite");
        let media = media_library(&library);
        let backups = root.join("backups");
        fs::create_dir_all(&backups).unwrap();
        let backup = backups.join("library-20261031-090000-manual.sqlite");
        fs::write(&backup, b"backup-main").unwrap();
        fs::write(&library, b"current-main").unwrap();
        fs::write(&media, b"current-media").unwrap();

        replace_library_with(&library, &backup).unwrap();
        assert_eq!(fs::read(&library).unwrap(), b"backup-main");
        assert_eq!(fs::read(&media).unwrap(), b"current-media");
        fs::remove_dir_all(root).unwrap();
    }
}
