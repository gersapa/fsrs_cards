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

const READY_TIMEOUT: Duration = Duration::from_secs(60);
const CORS_ORIGINS: &str =
    "http://tauri.localhost,https://tauri.localhost,tauri://localhost,\
     http://127.0.0.1:5173,http://localhost:5173";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendInfo {
    pub status: String,
    pub base_url: String,
    pub token: Option<String>,
    pub error: Option<String>,
    pub log_path: Option<String>,
    pub library_path: Option<String>,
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
        }
    }

    fn ready(
        base_url: String,
        token: Option<String>,
        log_path: Option<PathBuf>,
        library_path: Option<PathBuf>,
    ) -> Self {
        Self {
            status: "ready".into(),
            base_url,
            token,
            error: None,
            log_path: log_path.map(|path| path.display().to_string()),
            library_path: library_path.map(|path| path.display().to_string()),
        }
    }

    fn error(message: String, log_path: Option<PathBuf>, library_path: Option<PathBuf>) -> Self {
        Self {
            status: "error".into(),
            base_url: String::new(),
            token: None,
            error: Some(message),
            log_path: log_path.map(|path| path.display().to_string()),
            library_path: library_path.map(|path| path.display().to_string()),
        }
    }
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
}

impl BackendState {
    pub fn new() -> Self {
        Self {
            info: Mutex::new(BackendInfo::starting()),
            running: Mutex::new(None),
            spawning: AtomicBool::new(false),
            restoring: AtomicBool::new(false),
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
        state.replace_info(BackendInfo::ready(base_url, token, None, None));
        state.spawning.store(false, Ordering::SeqCst);
        return;
    }

    state.replace_info(BackendInfo::starting());
    std::thread::spawn(move || {
        let state = app.state::<BackendState>();
        match prepare_paths(&app) {
            Ok((library, log_path)) => {
                if let Err(message) = launch(&app, &state, &library, &log_path) {
                    state.replace_info(BackendInfo::error(
                        message,
                        Some(log_path),
                        Some(library),
                    ));
                }
            }
            Err(message) => state.replace_info(BackendInfo::error(message, None, None)),
        }
        state.spawning.store(false, Ordering::SeqCst);
    });
}

pub fn restart(app: &AppHandle) {
    let state = app.state::<BackendState>();
    if state.restoring.load(Ordering::SeqCst) || state.spawning.load(Ordering::SeqCst) {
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
    backup_name: &str,
) -> Result<RestoreOutcome, String> {
    if !should_spawn() {
        return Err(
            "Restore is only available when the desktop manages the library.".into(),
        );
    }
    if state.restoring.swap(true, Ordering::SeqCst) {
        return Err("A restore is already in progress.".into());
    }
    let result = restore_inner(app, state, backup_name);
    state.restoring.store(false, Ordering::SeqCst);
    result
}

fn restore_inner(
    app: &AppHandle,
    state: &BackendState,
    backup_name: &str,
) -> Result<RestoreOutcome, String> {
    if state.spawning.load(Ordering::SeqCst) {
        return Err("The backend is still starting; try again in a moment.".into());
    }

    let (library, log_path) = prepare_paths(app)?;
    let backups_dir = library
        .parent()
        .ok_or_else(|| "cannot resolve the library directory".to_string())?
        .join("backups");
    let backup = validate_backup_name(&backups_dir, backup_name)?;
    if !library.is_file() {
        return Err("there is no current library to back up before restoring".into());
    }

    stop(state);

    let rollback_dir = library
        .parent()
        .ok_or_else(|| "cannot resolve the library directory".to_string())?
        .join(format!(
            "restore-rollback-{}",
            Uuid::new_v4().simple()
        ));
    fs::create_dir_all(&rollback_dir)
        .map_err(|error| format!("cannot create the rollback directory: {error}"))?;
    if let Err(message) = copy_library_set(&library, &rollback_dir) {
        let _ = fs::remove_dir_all(&rollback_dir);
        let relaunch = launch(app, state, &library, &log_path);
        return match relaunch {
            Ok(()) => Err(format!(
                "Restore failed before changing the library ({message}); the library is running."
            )),
            Err(second) => {
                state.replace_info(BackendInfo::error(
                    format!("{message}; restart failed: {second}"),
                    Some(log_path),
                    Some(library),
                ));
                Err(format!(
                    "Restore failed ({message}); the backend could not restart ({second})."
                ))
            }
        };
    }

    let replace_result = replace_library_with(&library, &backup);
    if let Err(message) = replace_result {
        let _ = restore_library_set(&rollback_dir, &library);
        let relaunch = launch(app, state, &library, &log_path);
        let _ = fs::remove_dir_all(&rollback_dir);
        return match relaunch {
            Ok(()) => Err(format!(
                "Restore failed before replacing the library ({message}); the previous library is running."
            )),
            Err(second) => {
                state.replace_info(BackendInfo::error(
                    format!("{message}; restart failed: {second}"),
                    Some(log_path),
                    Some(library),
                ));
                Err(format!(
                    "Restore failed ({message}); the previous library could not be restarted ({second})."
                ))
            }
        };
    }

    match launch(app, state, &library, &log_path) {
        Ok(()) => {
            let _ = fs::remove_dir_all(&rollback_dir);
            Ok(RestoreOutcome {
                restored: true,
                backend_restarted: true,
                message: "Library restored.".into(),
            })
        }
        Err(first) => {
            let _ = remove_library_set(&library);
            let restore_result = restore_library_set(&rollback_dir, &library);
            if let Err(message) = restore_result {
                state.replace_info(BackendInfo::error(
                    message.clone(),
                    Some(log_path.clone()),
                    Some(library.clone()),
                ));
                return Err(format!(
                    "Restore failed ({first}); rolling back failed ({message}). The rollback files remain in {}.",
                    rollback_dir.display()
                ));
            }
            match launch(app, state, &library, &log_path) {
                Ok(()) => {
                    let _ = fs::remove_dir_all(&rollback_dir);
                    Ok(RestoreOutcome {
                        restored: false,
                        backend_restarted: true,
                        message: format!(
                            "Restore failed ({first}); the previous library was restored."
                        ),
                    })
                }
                Err(second) => {
                    state.replace_info(BackendInfo::error(
                        format!("{first}; rollback also failed: {second}"),
                        Some(log_path.clone()),
                        Some(library.clone()),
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

fn media_backup_for(backup: &Path) -> PathBuf {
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
        fs::copy(&path, destination.join(name)).map_err(|error| {
            format!("cannot copy {} for rollback: {error}", path.display())
        })?;
    }
    Ok(())
}

fn restore_library_set(source: &Path, library: &Path) -> Result<(), String> {
    let _ = remove_library_set(library);
    for entry in fs::read_dir(source).map_err(|error| {
        format!("cannot read the rollback directory {}: {error}", source.display())
    })? {
        let entry = entry.map_err(|error| format!("cannot read rollback entry: {error}"))?;
        let target = library
            .parent()
            .ok_or_else(|| "cannot resolve the library directory".to_string())?
            .join(entry.file_name());
        fs::copy(entry.path(), target).map_err(|error| {
            format!("cannot restore {}: {error}", entry.path().display())
        })?;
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

pub(crate) fn validate_backup_name(backups_dir: &Path, name: &str) -> Result<PathBuf, String> {
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name.contains('\0')
        || !name.starts_with("library-")
        || !name.ends_with(".sqlite")
    {
        return Err("invalid backup name".into());
    }
    if Path::new(name).file_name().and_then(|value| value.to_str()) != Some(name) {
        return Err("invalid backup name".into());
    }
    let canonical_dir = backups_dir
        .canonicalize()
        .map_err(|error| format!("cannot access the backups directory: {error}"))?;
    let candidate = canonical_dir
        .join(name)
        .canonicalize()
        .map_err(|error| format!("cannot access the backup: {error}"))?;
    if candidate.parent() != Some(canonical_dir.as_path()) || !candidate.is_file() {
        return Err("backup is outside the backups directory".into());
    }
    Ok(candidate)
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

fn prepare_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("cannot resolve the app data directory: {error}"))?;
    let library_dir = data.join("library");
    let logs_dir = data.join("logs");
    fs::create_dir_all(&library_dir)
        .map_err(|error| format!("cannot create {}: {error}", library_dir.display()))?;
    fs::create_dir_all(&logs_dir)
        .map_err(|error| format!("cannot create {}: {error}", logs_dir.display()))?;
    Ok((
        library_dir.join("library.sqlite"),
        logs_dir.join("api.log"),
    ))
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
        candidates.push(
            resource_dir
                .join("fsrs-cards-api")
                .join(executable_name()),
        );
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
    format!(
        "{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    )
}

fn launch(
    app: &AppHandle,
    state: &BackendState,
    library: &Path,
    log_path: &Path,
) -> Result<(), String> {
    let exe = resolve_backend_exe(app)?;
    let token = new_token();

    let mut command = Command::new(&exe);
    command
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg("0")
        .env("LIBRARY_PATH", library)
        .env("APP_ENV", "production")
        .env("AUTH_MODE", "local")
        .env("FSRS_API_TOKEN", &token)
        .env("CORS_ORIGINS", CORS_ORIGINS)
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
    spawn_stdout_reader(stdout, log_path.to_path_buf(), sender);
    spawn_stderr_reader(stderr, log_path.to_path_buf());

    match receiver.recv_timeout(READY_TIMEOUT) {
        Ok(Ok(port)) => {
            state.set_running(child, stdin);
            state.replace_info(BackendInfo::ready(
                format!("http://127.0.0.1:{port}"),
                Some(token),
                Some(log_path.to_path_buf()),
                Some(library.to_path_buf()),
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
        let dir = std::env::temp_dir().join(format!(
            "fsrs-backend-test-{}",
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn validates_backup_names_inside_the_backups_directory() {
        let root = temp_dir();
        let backups = root.join("backups");
        fs::create_dir_all(&backups).unwrap();
        let name = "library-20261031-090000-manual.sqlite";
        let backup = backups.join(name);
        fs::write(&backup, b"db").unwrap();

        let resolved = validate_backup_name(&backups, name).unwrap();
        assert_eq!(resolved, backup.canonicalize().unwrap());

        for invalid in [
            "",
            "../x.sqlite",
            "a/b.sqlite",
            "a\\b.sqlite",
            "library-x.txt",
            "manual.sqlite",
            "C:\\library-x.sqlite",
        ] {
            assert!(
                validate_backup_name(&backups, invalid).is_err(),
                "{invalid}"
            );
        }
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
