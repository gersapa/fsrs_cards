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
}

impl BackendState {
    pub fn new() -> Self {
        Self {
            info: Mutex::new(BackendInfo::starting()),
            running: Mutex::new(None),
            spawning: AtomicBool::new(false),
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
    if state.spawning.load(Ordering::SeqCst) {
        return;
    }
    stop(&state);
    start_async(app.clone());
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
}
