//! App-level desktop profile registry and the one-time move from the old
//! single-library layout.
//!
//! A profile is a folder under `profiles/<uuid>` containing the normal library
//! pair, media blobs, assistant index, and backups. The registry lives beside
//! those folders so it can be read before any library is opened. It stores only
//! picker metadata; `users.display_name` and `users.password_hash` inside the
//! library remain authoritative.

use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

pub const REGISTRY_VERSION: u32 = 1;
pub const REGISTRY_FILE: &str = "profiles.json";
pub const MIGRATION_FILE: &str = "profiles-migration.json";
pub const EMBEDDING_MODEL_DIR: &str = "paraphrase-multilingual-MiniLM-L12-v2";
const PROFILES_FOLDER: &str = "profiles";
const LEGACY_FOLDER: &str = "library";
const DEFAULT_PROFILE_NAME: &str = "Default";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileEntry {
    pub id: String,
    pub name: String,
    pub created_at: u64,
    pub last_used_at: u64,
    pub password_protected: bool,
    pub legacy_default: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    pub version: u32,
    pub active_profile_id: Option<String>,
    pub profiles: Vec<ProfileEntry>,
}

impl Registry {
    pub fn active(&self) -> Option<&ProfileEntry> {
        self.active_profile_id
            .as_deref()
            .and_then(|id| self.find(id))
    }

    pub fn find(&self, id: &str) -> Option<&ProfileEntry> {
        self.profiles.iter().find(|profile| profile.id == id)
    }

    pub fn find_mut(&mut self, id: &str) -> Option<&mut ProfileEntry> {
        self.profiles.iter_mut().find(|profile| profile.id == id)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.version != REGISTRY_VERSION {
            return Err(format!(
                "profiles.json uses unsupported version {}; this app supports version {}.",
                self.version, REGISTRY_VERSION
            ));
        }
        if let Some(active) = self.active_profile_id.as_deref() {
            if Uuid::parse_str(active).is_err() {
                return Err("profiles.json has an invalid active profile id.".into());
            }
            if self.find(active).is_none() {
                return Err("profiles.json points at a missing active profile.".into());
            }
        }
        let mut ids = std::collections::HashSet::new();
        let mut names = std::collections::HashSet::new();
        for profile in &self.profiles {
            if Uuid::parse_str(&profile.id).is_err() {
                return Err(format!("Profile {} has an invalid id.", profile.name));
            }
            if !ids.insert(profile.id.clone()) {
                return Err("profiles.json contains duplicate profile ids.".into());
            }
            let name = validate_name(&profile.name)?;
            if !names.insert(name.to_lowercase()) {
                return Err("profiles.json contains duplicate profile names.".into());
            }
        }
        Ok(())
    }
}

#[derive(Clone, Debug)]
pub struct ProfileDescription {
    pub locked: bool,
}

/// Operations the Rust shell needs before a library is open. The production
/// implementation shells out to `fsrs-cards-api --profile-admin`; tests use a
/// fake.
#[allow(dead_code)]
pub trait ProfileAdmin {
    fn snapshot(&self, library: &Path, backup_dir: &Path) -> Result<(), String>;
    fn describe(&self, library: &Path) -> Result<Option<ProfileDescription>, String>;
    fn lock_state(&self, library: &Path) -> Result<bool, String>;
    fn export(&self, library: &Path, destination: &Path) -> Result<(), String>;
    fn rename(&self, library: &Path, name: &str) -> Result<(), String>;
}

#[derive(Clone, Debug)]
pub struct CommandProfileAdmin {
    exe: PathBuf,
}

impl CommandProfileAdmin {
    pub fn new(exe: PathBuf) -> Self {
        Self { exe }
    }

    fn run(&self, args: &[OsString]) -> Result<Value, String> {
        let mut command = Command::new(&self.exe);
        command.args(args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let output = command
            .output()
            .map_err(|error| format!("cannot run {}: {error}", self.exe.display()))?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let line = stdout
            .lines()
            .rev()
            .find(|line| !line.trim().is_empty())
            .unwrap_or_default();
        let value = serde_json::from_str::<Value>(line).map_err(|error| {
            let stderr = String::from_utf8_lossy(&output.stderr);
            format!("profile admin returned no JSON ({error}); stdout: {stdout}; stderr: {stderr}")
        })?;
        if !output.status.success() {
            let message = value
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("profile admin failed");
            return Err(message.to_string());
        }
        Ok(value)
    }

    fn library_args(library: &Path) -> OsString {
        library.as_os_str().to_owned()
    }
}

impl ProfileAdmin for CommandProfileAdmin {
    fn snapshot(&self, library: &Path, backup_dir: &Path) -> Result<(), String> {
        self.run(&[
            OsString::from("--profile-admin"),
            OsString::from("snapshot"),
            OsString::from("--library"),
            Self::library_args(library),
            OsString::from("--backup-dir"),
            backup_dir.as_os_str().to_owned(),
        ])?;
        Ok(())
    }

    fn describe(&self, library: &Path) -> Result<Option<ProfileDescription>, String> {
        let value = self.run(&[
            OsString::from("--profile-admin"),
            OsString::from("describe"),
            OsString::from("--library"),
            Self::library_args(library),
        ])?;
        let locked = value
            .get("locked")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        Ok(Some(ProfileDescription { locked }))
    }

    fn lock_state(&self, library: &Path) -> Result<bool, String> {
        let value = self.run(&[
            OsString::from("--profile-admin"),
            OsString::from("lock-state"),
            OsString::from("--library"),
            Self::library_args(library),
        ])?;
        Ok(value
            .get("locked")
            .and_then(Value::as_bool)
            .unwrap_or(false))
    }

    fn export(&self, library: &Path, destination: &Path) -> Result<(), String> {
        self.run(&[
            OsString::from("--profile-admin"),
            OsString::from("export"),
            OsString::from("--library"),
            Self::library_args(library),
            OsString::from("--destination"),
            destination.as_os_str().to_owned(),
        ])?;
        Ok(())
    }

    fn rename(&self, library: &Path, name: &str) -> Result<(), String> {
        self.run(&[
            OsString::from("--profile-admin"),
            OsString::from("rename"),
            OsString::from("--library"),
            Self::library_args(library),
            OsString::from("--name"),
            OsString::from(name),
        ])?;
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSummary {
    pub id: String,
    pub name: String,
    pub active: bool,
    pub locked: bool,
    pub missing: bool,
    pub legacy_default: bool,
    pub last_used_at: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesList {
    pub active_profile_id: Option<String>,
    pub profiles: Vec<ProfileSummary>,
}

pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

pub fn profiles_root(data: &Path) -> PathBuf {
    data.join(PROFILES_FOLDER)
}

pub fn profile_dir(data: &Path, id: &str) -> PathBuf {
    profiles_root(data).join(id)
}

pub fn library_path(data: &Path, id: &str) -> PathBuf {
    profile_dir(data, id).join("library.sqlite")
}

pub fn models_dir(data: &Path) -> PathBuf {
    data.join("models")
}

pub fn archive_dir(data: &Path) -> PathBuf {
    data.join("profile-archives")
}

pub fn log_path(data: &Path) -> PathBuf {
    data.join("logs").join("api.log")
}

pub const DELETE_AUTHORIZATION_FILE: &str = ".delete-authorization.json";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub struct DeleteAuthorization {
    pub version: u32,
    pub token: String,
    pub expires_at_unix: u64,
    pub archive_path: String,
    pub user_id: String,
}

pub fn read_delete_authorization(
    profile_dir: &Path,
    now: u64,
) -> Result<DeleteAuthorization, String> {
    let path = profile_dir.join(DELETE_AUTHORIZATION_FILE);
    let raw = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let authorization: DeleteAuthorization = serde_json::from_str(&raw)
        .map_err(|error| format!("{} is invalid: {error}", path.display()))?;
    if authorization.version != 1 {
        return Err("The delete authorization has an unsupported version.".into());
    }
    if authorization.expires_at_unix < now {
        return Err("The delete authorization has expired. Try again.".into());
    }
    Ok(authorization)
}

pub fn validate_delete_authorization(
    authorization: &DeleteAuthorization,
    token: &str,
    profile_dir: &Path,
) -> Result<(), String> {
    if authorization.token != token {
        return Err("The delete authorization does not match this request.".into());
    }
    let archive = PathBuf::from(&authorization.archive_path);
    if !archive.is_dir() {
        return Err("The final backup folder is missing; deletion was cancelled.".into());
    }
    let archive_canonical = archive
        .canonicalize()
        .map_err(|error| format!("cannot access the final backup: {error}"))?;
    let profile_canonical = profile_dir
        .canonicalize()
        .map_err(|error| format!("cannot access the profile folder: {error}"))?;
    if archive_canonical.starts_with(&profile_canonical) {
        return Err("The final backup is inside the profile; deletion was cancelled.".into());
    }
    Ok(())
}

pub fn remove_profile_dir(profile_dir: &Path) -> Result<(), String> {
    use std::time::Duration;
    for attempt in 0..4 {
        match fs::remove_dir_all(profile_dir) {
            Ok(()) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(_error) if attempt < 3 => {
                std::thread::sleep(Duration::from_millis(150));
            }
            Err(error) => {
                return Err(format!("cannot remove {}: {error}", profile_dir.display()));
            }
        }
    }
    Ok(())
}

/// Update the registry hint from the backend; returns true when it changed.
///
/// Called on every launch, so callers should skip `save` when this reports no
/// change (the registry write copies the file and fsyncs).
pub fn apply_identity(entry: &mut ProfileEntry, name: &str, password_protected: bool) -> bool {
    let mut changed = false;
    if entry.name != name {
        entry.name = name.to_string();
        changed = true;
    }
    if entry.password_protected != password_protected {
        entry.password_protected = password_protected;
        changed = true;
    }
    changed
}

pub fn validate_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Enter a profile name.".into());
    }
    if trimmed.chars().count() > 200 {
        return Err("Profile names can be at most 200 characters.".into());
    }
    if trimmed.chars().any(char::is_control) {
        return Err("Profile names cannot contain control characters.".into());
    }
    Ok(trimmed.to_string())
}

pub fn load(data: &Path) -> Result<Option<Registry>, String> {
    let path = data.join(REGISTRY_FILE);
    if !path.is_file() {
        return Ok(None);
    }
    load_file(&path).map(Some)
}

fn load_file(path: &Path) -> Result<Registry, String> {
    let raw = fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let registry: Registry = serde_json::from_str(&raw)
        .map_err(|error| format!("{} is invalid: {error}", path.display()))?;
    registry.validate()?;
    Ok(registry)
}

pub fn save(data: &Path, registry: &Registry) -> Result<(), String> {
    registry.validate()?;
    let path = data.join(REGISTRY_FILE);
    let backup = data.join(format!("{REGISTRY_FILE}.bak"));
    if path.is_file() {
        let _ = fs::copy(&path, &backup);
    }
    let temp = data.join(format!("{REGISTRY_FILE}.tmp"));
    let raw = serde_json::to_vec_pretty(registry)
        .map_err(|error| format!("cannot encode profiles.json: {error}"))?;
    let mut file = fs::File::create(&temp)
        .map_err(|error| format!("cannot create {}: {error}", temp.display()))?;
    file.write_all(&raw)
        .map_err(|error| format!("cannot write {}: {error}", temp.display()))?;
    file.sync_all()
        .map_err(|error| format!("cannot flush {}: {error}", temp.display()))?;
    #[cfg(windows)]
    {
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|error| format!("cannot replace {}: {error}", path.display()))?;
        }
    }
    fs::rename(&temp, &path)
        .map_err(|error| format!("cannot replace {}: {error}", path.display()))?;
    Ok(())
}

pub fn load_with_recovery(data: &Path) -> Result<Option<Registry>, String> {
    match load(data) {
        Ok(value) => Ok(value),
        Err(_message) => {
            if let Some(version) = unsupported_version(data) {
                return Err(format!(
                    "profiles.json uses unsupported version {version}; this app supports version {REGISTRY_VERSION}. Update FSRS Cards."
                ));
            }
            let backup = data.join(format!("{REGISTRY_FILE}.bak"));
            if backup.is_file() {
                if let Ok(registry) = load_file(&backup) {
                    let _ = save(data, &registry);
                    return Ok(Some(registry));
                }
            }
            quarantine_registry(data);
            let rebuilt = rebuild_from_folders(data)?;
            if rebuilt.profiles.is_empty() {
                return Ok(None);
            }
            save(data, &rebuilt)?;
            Ok(Some(rebuilt))
        }
    }
}

fn unsupported_version(data: &Path) -> Option<u32> {
    let raw = fs::read_to_string(data.join(REGISTRY_FILE)).ok()?;
    let value: Value = serde_json::from_str(&raw).ok()?;
    let version = value.get("version")?.as_u64()? as u32;
    if version != REGISTRY_VERSION {
        Some(version)
    } else {
        None
    }
}

fn quarantine_registry(data: &Path) {
    let path = data.join(REGISTRY_FILE);
    if path.is_file() {
        let target = data.join(format!("{REGISTRY_FILE}.corrupt-{}", now_unix()));
        let _ = fs::rename(&path, target);
    }
    let _ = fs::remove_file(data.join(format!("{REGISTRY_FILE}.tmp")));
}

pub fn rebuild_from_folders(data: &Path) -> Result<Registry, String> {
    let root = profiles_root(data);
    let mut ids: Vec<String> = Vec::new();
    if root.is_dir() {
        for entry in fs::read_dir(&root)
            .map_err(|error| format!("cannot read {}: {error}", root.display()))?
        {
            let entry = entry.map_err(|error| format!("cannot read profile folder: {error}"))?;
            if !entry
                .file_type()
                .map_err(|error| format!("cannot inspect profile folder: {error}"))?
                .is_dir()
            {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if Uuid::parse_str(&name).is_err() {
                continue;
            }
            if !library_path(data, &name).is_file() {
                continue;
            }
            ids.push(name);
        }
    }
    ids.sort();
    let legacy = ids.len() == 1;
    let now = now_unix();
    let profiles = ids
        .into_iter()
        .enumerate()
        .map(|(index, id)| ProfileEntry {
            name: if index == 0 {
                DEFAULT_PROFILE_NAME.to_string()
            } else {
                format!("Recovered {}", &id[..8.min(id.len())])
            },
            id,
            created_at: now,
            last_used_at: now,
            password_protected: false,
            legacy_default: legacy && index == 0,
        })
        .collect::<Vec<_>>();
    let active = profiles.first().map(|profile| profile.id.clone());
    Ok(Registry {
        version: REGISTRY_VERSION,
        active_profile_id: active,
        profiles,
    })
}

pub fn initialize(data: &Path, admin: &dyn ProfileAdmin) -> Result<Registry, String> {
    if let Some(registry) = load_with_recovery(data)? {
        if !registry.profiles.is_empty() {
            return Ok(registry);
        }
    }
    let marker = data.join(MIGRATION_FILE);
    if marker.is_file() {
        return recover_migration(data, admin, &marker);
    }
    let legacy = data.join(LEGACY_FOLDER);
    if legacy.is_dir() {
        return migrate_legacy(data, admin, &legacy);
    }
    let rebuilt = rebuild_from_folders(data)?;
    if !rebuilt.profiles.is_empty() {
        save(data, &rebuilt)?;
        return Ok(rebuilt);
    }
    create_default(data)
}

pub fn default_entry(id: String, now: u64) -> ProfileEntry {
    ProfileEntry {
        id,
        name: DEFAULT_PROFILE_NAME.to_string(),
        created_at: now,
        last_used_at: now,
        password_protected: false,
        legacy_default: false,
    }
}

pub fn create_default(data: &Path) -> Result<Registry, String> {
    let id = Uuid::new_v4().to_string();
    fs::create_dir_all(profile_dir(data, &id))
        .map_err(|error| format!("cannot create the profile folder: {error}"))?;
    let registry = Registry {
        version: REGISTRY_VERSION,
        active_profile_id: Some(id.clone()),
        profiles: vec![default_entry(id, now_unix())],
    };
    save(data, &registry)?;
    Ok(registry)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RemovalPlan {
    pub registry: Registry,
    pub removed_was_active: bool,
    pub replacement: Option<ProfileEntry>,
}

/// Remove one profile entry and keep the registry usable.
///
/// When the removed entry was the last one, a new `Default` entry is inserted and
/// made active. The caller creates the replacement folder before saving so a failed
/// folder removal cannot leave the registry empty on disk.
pub fn plan_removal(
    mut registry: Registry,
    removed_id: &str,
    replacement_id: String,
    now: u64,
) -> Result<RemovalPlan, String> {
    if registry.find(removed_id).is_none() {
        return Err("That profile does not exist.".to_string());
    }
    let removed_was_active = registry.active_profile_id.as_deref() == Some(removed_id);
    registry.profiles.retain(|profile| profile.id != removed_id);
    let replacement = if registry.profiles.is_empty() {
        let replacement = default_entry(replacement_id, now);
        registry.profiles.push(replacement.clone());
        registry.active_profile_id = Some(replacement.id.clone());
        Some(replacement)
    } else {
        if removed_was_active {
            registry.active_profile_id =
                registry.profiles.first().map(|profile| profile.id.clone());
        }
        None
    };
    registry.validate()?;
    Ok(RemovalPlan {
        registry,
        removed_was_active,
        replacement,
    })
}

fn migrate_legacy(
    data: &Path,
    admin: &dyn ProfileAdmin,
    legacy: &Path,
) -> Result<Registry, String> {
    let legacy_library = legacy.join("library.sqlite");
    if legacy_library.is_file() {
        admin
            .snapshot(&legacy_library, &legacy.join("backups"))
            .map_err(|message| {
                format!("cannot snapshot the existing library before moving it: {message}")
            })?;
    }

    let id = Uuid::new_v4().to_string();
    let target = profile_dir(data, &id);
    fs::create_dir_all(profiles_root(data))
        .map_err(|error| format!("cannot create {}: {error}", profiles_root(data).display()))?;
    let marker = data.join(MIGRATION_FILE);
    write_json_atomic(
        &marker,
        &serde_json::json!({
            "version": 1,
            "state": "moving",
            "profileId": id,
            "legacyPath": legacy.display().to_string(),
        }),
    )?;
    if let Err(error) = fs::rename(legacy, &target) {
        let _ = fs::remove_file(&marker);
        return Err(format!(
            "cannot move {} to {}: {error}",
            legacy.display(),
            target.display()
        ));
    }
    let entry = finish_migration(data, admin, &id, &target, &marker)?;
    Ok(entry)
}

fn recover_migration(
    data: &Path,
    admin: &dyn ProfileAdmin,
    marker: &Path,
) -> Result<Registry, String> {
    let raw = fs::read_to_string(marker)
        .map_err(|error| format!("cannot read {}: {error}", marker.display()))?;
    let value: Value = serde_json::from_str(&raw)
        .map_err(|error| format!("{} is invalid: {error}", marker.display()))?;
    let id = value
        .get("profileId")
        .and_then(Value::as_str)
        .ok_or_else(|| "profiles-migration.json has no profile id.".to_string())?
        .to_string();
    if Uuid::parse_str(&id).is_err() {
        return Err("profiles-migration.json has an invalid profile id.".into());
    }
    let target = profile_dir(data, &id);
    let legacy = value
        .get("legacyPath")
        .and_then(Value::as_str)
        .map(PathBuf::from);
    if let Some(legacy) = legacy.as_deref() {
        if legacy.is_dir() && !target.is_dir() {
            fs::rename(legacy, &target).map_err(|error| {
                format!(
                    "cannot finish moving {} to {}: {error}",
                    legacy.display(),
                    target.display()
                )
            })?;
        }
    }
    if !target.is_dir() {
        return Err("the interrupted migration has no profile folder to recover.".into());
    }
    let registry = finish_migration(data, admin, &id, &target, marker)?;
    Ok(registry)
}

fn finish_migration(
    data: &Path,
    admin: &dyn ProfileAdmin,
    id: &str,
    target: &Path,
    marker: &Path,
) -> Result<Registry, String> {
    let legacy_models = target.join("models");
    let shared_models = models_dir(data);
    if legacy_models.is_dir() && !shared_models.exists() {
        let _ = fs::rename(&legacy_models, &shared_models);
    }
    let library = target.join("library.sqlite");
    let description = if library.is_file() {
        admin.describe(&library).ok().flatten()
    } else {
        None
    };
    let now = now_unix();
    let registry = Registry {
        version: REGISTRY_VERSION,
        active_profile_id: Some(id.to_string()),
        profiles: vec![ProfileEntry {
            id: id.to_string(),
            name: DEFAULT_PROFILE_NAME.to_string(),
            created_at: now,
            last_used_at: now,
            password_protected: description.map(|value| value.locked).unwrap_or(false),
            legacy_default: true,
        }],
    };
    save(data, &registry)?;
    let _ = fs::remove_file(marker);
    Ok(registry)
}

fn write_json_atomic(path: &Path, value: &Value) -> Result<(), String> {
    let temp = path.with_extension("json.tmp");
    let raw = serde_json::to_vec_pretty(value)
        .map_err(|error| format!("cannot encode {}: {error}", path.display()))?;
    let mut file = fs::File::create(&temp)
        .map_err(|error| format!("cannot create {}: {error}", temp.display()))?;
    file.write_all(&raw)
        .map_err(|error| format!("cannot write {}: {error}", temp.display()))?;
    file.sync_all()
        .map_err(|error| format!("cannot flush {}: {error}", temp.display()))?;
    #[cfg(windows)]
    {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    }
    fs::rename(&temp, path)
        .map_err(|error| format!("cannot replace {}: {error}", path.display()))?;
    Ok(())
}

pub fn summarize(data: &Path, registry: &Registry) -> ProfilesList {
    let active = registry.active_profile_id.clone();
    let profiles = registry
        .profiles
        .iter()
        .map(|profile| summary_for(data, &active, profile))
        .collect();
    ProfilesList {
        active_profile_id: active,
        profiles,
    }
}

pub fn summary_for(data: &Path, active: &Option<String>, profile: &ProfileEntry) -> ProfileSummary {
    ProfileSummary {
        id: profile.id.clone(),
        name: profile.name.clone(),
        active: active.as_deref() == Some(profile.id.as_str()),
        locked: profile.password_protected,
        missing: !profile_dir(data, &profile.id).is_dir(),
        legacy_default: profile.legacy_default,
        last_used_at: profile.last_used_at,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    fn identity_entry(name: &str, password_protected: bool) -> ProfileEntry {
        ProfileEntry {
            id: "profile".into(),
            name: name.into(),
            created_at: 0,
            last_used_at: 0,
            password_protected,
            legacy_default: false,
        }
    }

    #[test]
    fn apply_identity_reports_a_change() {
        let mut value = identity_entry("Old", false);
        assert!(apply_identity(&mut value, "New", true));
        assert_eq!(value.name, "New");
        assert!(value.password_protected);
    }

    #[test]
    fn apply_identity_is_a_noop_when_unchanged() {
        let mut value = identity_entry("Same", true);
        assert!(!apply_identity(&mut value, "Same", true));
    }

    #[derive(Default)]
    struct FakeAdmin {
        snapshot_ok: bool,
        describe: Option<ProfileDescription>,
        calls: Mutex<Vec<String>>,
    }

    impl ProfileAdmin for FakeAdmin {
        fn snapshot(&self, library: &Path, backup_dir: &Path) -> Result<(), String> {
            self.calls.lock().unwrap().push(format!(
                "snapshot:{}:{}",
                library.display(),
                backup_dir.display()
            ));
            if self.snapshot_ok {
                fs::create_dir_all(backup_dir).unwrap();
                fs::write(backup_dir.join("snapshot.sqlite"), b"x").unwrap();
                Ok(())
            } else {
                Err("snapshot failed".into())
            }
        }

        fn describe(&self, _library: &Path) -> Result<Option<ProfileDescription>, String> {
            Ok(self.describe.clone())
        }

        fn lock_state(&self, _library: &Path) -> Result<bool, String> {
            Ok(self
                .describe
                .as_ref()
                .map(|value| value.locked)
                .unwrap_or(false))
        }

        fn export(&self, _library: &Path, _destination: &Path) -> Result<(), String> {
            Ok(())
        }

        fn rename(&self, library: &Path, name: &str) -> Result<(), String> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("rename:{}:{}", library.display(), name));
            Ok(())
        }
    }

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("fsrs-profiles-{}", Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn entry(name: &str, id: &str) -> ProfileEntry {
        ProfileEntry {
            id: id.to_string(),
            name: name.to_string(),
            created_at: 1,
            last_used_at: 2,
            password_protected: false,
            legacy_default: false,
        }
    }

    #[test]
    fn registry_round_trip() {
        let temp = TempDir::new();
        let id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(id.clone()),
            profiles: vec![entry("Default", &id)],
        };
        save(temp.path(), &registry).unwrap();
        let loaded = load(temp.path()).unwrap().unwrap();
        assert_eq!(loaded, registry);
        assert!(temp.path().join("profiles.json").is_file());
    }

    #[test]
    fn rejects_duplicate_names_case_insensitively() {
        let id_a = Uuid::new_v4().to_string();
        let id_b = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(id_a.clone()),
            profiles: vec![entry("Default", &id_a), entry("default", &id_b)],
        };
        assert!(registry.validate().is_err());
    }

    #[test]
    fn rejects_unknown_version() {
        let temp = TempDir::new();
        fs::write(
            temp.path().join(REGISTRY_FILE),
            r#"{"version":99,"activeProfileId":null,"profiles":[]}"#,
        )
        .unwrap();
        assert!(load(temp.path()).is_err());
    }

    #[test]
    fn restores_from_bak_when_registry_is_corrupt() {
        let temp = TempDir::new();
        let id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(id.clone()),
            profiles: vec![entry("Default", &id)],
        };
        save(temp.path(), &registry).unwrap();
        fs::copy(
            temp.path().join(REGISTRY_FILE),
            temp.path().join("profiles.json.bak"),
        )
        .unwrap();
        fs::write(temp.path().join(REGISTRY_FILE), b"{not json").unwrap();
        let recovered = load_with_recovery(temp.path()).unwrap().unwrap();
        assert_eq!(recovered, registry);
    }

    #[test]
    fn rebuilds_orphan_profile_folders() {
        let temp = TempDir::new();
        let id = Uuid::new_v4().to_string();
        fs::create_dir_all(profile_dir(temp.path(), &id)).unwrap();
        fs::write(library_path(temp.path(), &id), b"x").unwrap();
        let rebuilt = rebuild_from_folders(temp.path()).unwrap();
        assert_eq!(rebuilt.profiles.len(), 1);
        assert_eq!(rebuilt.profiles[0].name, "Default");
        assert!(rebuilt.profiles[0].legacy_default);
        assert_eq!(rebuilt.active_profile_id, Some(id));
    }

    #[test]
    fn fresh_install_creates_default() {
        let temp = TempDir::new();
        let admin = FakeAdmin::default();
        let registry = initialize(temp.path(), &admin).unwrap();
        assert_eq!(registry.profiles.len(), 1);
        assert_eq!(registry.profiles[0].name, "Default");
        assert!(profile_dir(temp.path(), &registry.profiles[0].id).is_dir());
        assert!(!registry.profiles[0].legacy_default);
    }

    #[test]
    fn removal_of_the_last_profile_creates_an_active_default() {
        let old_id = Uuid::new_v4().to_string();
        let new_id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(old_id.clone()),
            profiles: vec![entry("Old", &old_id)],
        };
        let plan = plan_removal(registry, &old_id, new_id.clone(), 7).unwrap();
        assert!(plan.removed_was_active);
        let replacement = plan.replacement.expect("replacement");
        assert_eq!(replacement.id, new_id);
        assert_eq!(replacement.name, DEFAULT_PROFILE_NAME);
        assert_eq!(replacement.created_at, 7);
        assert_eq!(replacement.last_used_at, 7);
        assert!(!replacement.password_protected);
        assert!(!replacement.legacy_default);
        assert_eq!(plan.registry.profiles.len(), 1);
        assert_eq!(
            plan.registry.active_profile_id.as_deref(),
            Some(new_id.as_str())
        );
        plan.registry.validate().unwrap();
    }

    #[test]
    fn removal_of_the_last_profile_named_default_does_not_duplicate_the_name() {
        let old_id = Uuid::new_v4().to_string();
        let new_id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(old_id.clone()),
            profiles: vec![entry(DEFAULT_PROFILE_NAME, &old_id)],
        };
        let plan = plan_removal(registry, &old_id, new_id, 7).unwrap();
        assert_eq!(plan.registry.profiles.len(), 1);
        assert_eq!(plan.registry.profiles[0].name, DEFAULT_PROFILE_NAME);
        plan.registry.validate().unwrap();
    }

    #[test]
    fn removal_of_an_active_profile_activates_the_first_remaining() {
        let first_id = Uuid::new_v4().to_string();
        let second_id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(first_id.clone()),
            profiles: vec![entry("A", &first_id), entry("B", &second_id)],
        };
        let plan = plan_removal(registry, &first_id, Uuid::new_v4().to_string(), 7).unwrap();
        assert!(plan.removed_was_active);
        assert!(plan.replacement.is_none());
        assert_eq!(plan.registry.profiles.len(), 1);
        assert_eq!(
            plan.registry.active_profile_id.as_deref(),
            Some(second_id.as_str())
        );
    }

    #[test]
    fn removal_of_an_inactive_profile_keeps_the_current_active() {
        let active_id = Uuid::new_v4().to_string();
        let other_id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(active_id.clone()),
            profiles: vec![entry("A", &active_id), entry("B", &other_id)],
        };
        let plan = plan_removal(registry, &other_id, Uuid::new_v4().to_string(), 7).unwrap();
        assert!(!plan.removed_was_active);
        assert!(plan.replacement.is_none());
        assert_eq!(
            plan.registry.active_profile_id.as_deref(),
            Some(active_id.as_str())
        );
    }

    #[test]
    fn removal_of_an_inactive_profile_without_an_active_leaves_none_active() {
        let first_id = Uuid::new_v4().to_string();
        let second_id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: None,
            profiles: vec![entry("A", &first_id), entry("B", &second_id)],
        };
        let plan = plan_removal(registry, &second_id, Uuid::new_v4().to_string(), 7).unwrap();
        assert!(!plan.removed_was_active);
        assert!(plan.replacement.is_none());
        assert!(plan.registry.active_profile_id.is_none());
    }

    #[test]
    fn removal_of_an_unknown_profile_is_an_error() {
        let id = Uuid::new_v4().to_string();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: Some(id.clone()),
            profiles: vec![entry("A", &id)],
        };
        assert!(plan_removal(
            registry,
            &Uuid::new_v4().to_string(),
            Uuid::new_v4().to_string(),
            7
        )
        .is_err());
    }

    #[test]
    fn initialize_replaces_an_empty_registry_with_a_default() {
        let temp = TempDir::new();
        let registry = Registry {
            version: REGISTRY_VERSION,
            active_profile_id: None,
            profiles: vec![],
        };
        save(temp.path(), &registry).unwrap();
        let initialized = initialize(temp.path(), &FakeAdmin::default()).unwrap();
        assert_eq!(initialized.profiles.len(), 1);
        assert_eq!(initialized.profiles[0].name, DEFAULT_PROFILE_NAME);
        assert!(profile_dir(temp.path(), &initialized.profiles[0].id).is_dir());
    }

    #[test]
    fn migrates_legacy_library_and_shared_models() {
        let temp = TempDir::new();
        let legacy = temp.path().join(LEGACY_FOLDER);
        fs::create_dir_all(legacy.join("models")).unwrap();
        fs::write(legacy.join("library.sqlite"), b"library").unwrap();
        fs::write(legacy.join("models").join("model.onnx"), b"model").unwrap();
        let admin = FakeAdmin {
            snapshot_ok: true,
            describe: Some(ProfileDescription { locked: true }),
            calls: Mutex::new(Vec::new()),
        };
        let registry = initialize(temp.path(), &admin).unwrap();
        let profile = &registry.profiles[0];
        assert_eq!(profile.name, "Default");
        assert!(profile.legacy_default);
        assert!(profile.password_protected);
        assert_eq!(registry.active_profile_id, Some(profile.id.clone()));
        assert!(!legacy.exists());
        assert!(library_path(temp.path(), &profile.id).is_file());
        assert!(models_dir(temp.path()).join("model.onnx").is_file());
        assert!(!temp.path().join(MIGRATION_FILE).exists());
    }

    #[test]
    fn aborts_migration_when_snapshot_fails() {
        let temp = TempDir::new();
        let legacy = temp.path().join(LEGACY_FOLDER);
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join("library.sqlite"), b"library").unwrap();
        let admin = FakeAdmin::default();
        let result = initialize(temp.path(), &admin);
        assert!(result.is_err());
        assert!(legacy.join("library.sqlite").is_file());
        assert!(!temp.path().join(REGISTRY_FILE).exists());
    }

    #[test]
    fn validates_delete_authorization() {
        let temp = TempDir::new();
        let profile = temp.path().join("profile");
        fs::create_dir_all(&profile).unwrap();
        let archive = temp.path().join("archive");
        fs::create_dir_all(&archive).unwrap();
        let now = now_unix();
        let authorization = DeleteAuthorization {
            version: 1,
            token: "token".into(),
            expires_at_unix: now + 300,
            archive_path: archive.display().to_string(),
            user_id: "user".into(),
        };
        write_json_atomic(
            &profile.join(DELETE_AUTHORIZATION_FILE),
            &serde_json::to_value(&authorization).unwrap(),
        )
        .unwrap();
        let read = read_delete_authorization(&profile, now).unwrap();
        assert_eq!(read, authorization);
        validate_delete_authorization(&read, "token", &profile).unwrap();
        assert!(validate_delete_authorization(&read, "other", &profile).is_err());

        let inside = DeleteAuthorization {
            archive_path: profile.display().to_string(),
            ..authorization.clone()
        };
        assert!(validate_delete_authorization(&inside, "token", &profile).is_err());

        let expired = DeleteAuthorization {
            expires_at_unix: 0,
            ..authorization
        };
        write_json_atomic(
            &profile.join(DELETE_AUTHORIZATION_FILE),
            &serde_json::to_value(&expired).unwrap(),
        )
        .unwrap();
        assert!(read_delete_authorization(&profile, now).is_err());
    }

    #[test]
    fn recovers_interrupted_migration() {
        let temp = TempDir::new();
        let id = Uuid::new_v4().to_string();
        let target = profile_dir(temp.path(), &id);
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join("library.sqlite"), b"library").unwrap();
        write_json_atomic(
            &temp.path().join(MIGRATION_FILE),
            &serde_json::json!({
                "version": 1,
                "state": "moving",
                "profileId": id,
                "legacyPath": temp.path().join(LEGACY_FOLDER).display().to_string(),
            }),
        )
        .unwrap();
        let admin = FakeAdmin::default();
        let registry = initialize(temp.path(), &admin).unwrap();
        assert_eq!(registry.profiles.len(), 1);
        assert_eq!(registry.profiles[0].id, id);
        assert!(!temp.path().join(MIGRATION_FILE).exists());
    }
}
