//! Per-profile main-window placement.
//!
//! The app opens maximized unless the active profile has a saved placement.
//! Placement lives in `window-state.json` beside `profiles.json`, keyed by
//! profile id, because it is device-local and never part of a portable profile
//! backup. Deleting a profile removes its entry.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::profiles;

pub const STATE_FILE: &str = "window-state.json";
pub const STATE_VERSION: u32 = 1;
const UNSCOPED_PROFILE_KEY: &str = "__device__";
const MIN_RESTORABLE_WIDTH: u32 = 200;
const MIN_RESTORABLE_HEIGHT: u32 = 150;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl WindowBounds {
    fn is_restorable(self) -> bool {
        self.width >= MIN_RESTORABLE_WIDTH && self.height >= MIN_RESTORABLE_HEIGHT
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowPlacement {
    pub maximized: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounds: Option<WindowBounds>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WindowStateFile {
    version: u32,
    #[serde(default)]
    profiles: BTreeMap<String, WindowPlacement>,
}

impl Default for WindowStateFile {
    fn default() -> Self {
        Self {
            version: STATE_VERSION,
            profiles: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct WorkArea {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Default)]
struct Tracker {
    last_normal: Option<WindowBounds>,
    last_maximized: bool,
}

static TRACKER: Mutex<Option<Tracker>> = Mutex::new(None);

fn with_tracker<R>(f: impl FnOnce(&mut Tracker) -> R) -> R {
    let mut guard = TRACKER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    f(guard.get_or_insert_with(Tracker::default))
}

fn load_store(data: &Path) -> WindowStateFile {
    let path = data.join(STATE_FILE);
    let Ok(raw) = fs::read_to_string(&path) else {
        return WindowStateFile::default();
    };
    match serde_json::from_str::<WindowStateFile>(&raw) {
        Ok(file) if file.version == STATE_VERSION => file,
        _ => WindowStateFile::default(),
    }
}

fn save_store(data: &Path, store: &WindowStateFile) -> Result<(), String> {
    fs::create_dir_all(data)
        .map_err(|error| format!("cannot create {}: {error}", data.display()))?;
    let path = data.join(STATE_FILE);
    let temp = data.join(format!("{STATE_FILE}.tmp"));
    let raw = serde_json::to_vec_pretty(store)
        .map_err(|error| format!("cannot encode window-state.json: {error}"))?;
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

fn read_placement(data: &Path, key: &str) -> Option<WindowPlacement> {
    load_store(data).profiles.remove(key)
}

fn write_placement(data: &Path, key: &str, placement: &WindowPlacement) -> Result<(), String> {
    let mut store = load_store(data);
    store.version = STATE_VERSION;
    store.profiles.insert(key.to_string(), placement.clone());
    save_store(data, &store)
}

fn remove_placement(data: &Path, key: &str) -> Result<(), String> {
    let mut store = load_store(data);
    if store.profiles.remove(key).is_none() {
        return Ok(());
    }
    save_store(data, &store)
}

fn app_data(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok()
}

fn profile_key(app: &AppHandle) -> Option<String> {
    if !crate::backend::profiles_managed() {
        return Some(UNSCOPED_PROFILE_KEY.to_string());
    }
    let data = app_data(app)?;
    match profiles::load(&data) {
        Ok(Some(registry)) => registry.active_profile_id,
        _ => None,
    }
}

fn current_bounds(window: &WebviewWindow) -> Option<WindowBounds> {
    let position = window.outer_position().ok()?;
    let size = window.inner_size().ok()?;
    let bounds = WindowBounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    };
    bounds.is_restorable().then_some(bounds)
}

fn intersection_area(bounds: WindowBounds, area: &WorkArea) -> i64 {
    let left = i64::from(bounds.x).max(i64::from(area.x));
    let top = i64::from(bounds.y).max(i64::from(area.y));
    let right = (i64::from(bounds.x) + i64::from(bounds.width))
        .min(i64::from(area.x) + i64::from(area.width));
    let bottom = (i64::from(bounds.y) + i64::from(bounds.height))
        .min(i64::from(area.y) + i64::from(area.height));
    (right - left).max(0) * (bottom - top).max(0)
}

/// Keep a saved window inside a connected monitor's work area. The monitor
/// with the largest overlap wins; when the saved window is on no monitor,
/// `preferred` (the primary monitor) is used.
fn fit_bounds_to_work_areas(
    bounds: WindowBounds,
    areas: &[WorkArea],
    preferred: usize,
) -> Option<WindowBounds> {
    if !bounds.is_restorable() {
        return None;
    }
    let usable: Vec<&WorkArea> = areas
        .iter()
        .filter(|area| area.width > 0 && area.height > 0)
        .collect();
    if usable.is_empty() {
        return Some(bounds);
    }
    let best = usable
        .iter()
        .copied()
        .map(|area| (intersection_area(bounds, area), area))
        .filter(|(overlap, _)| *overlap > 0)
        .max_by_key(|(overlap, _)| *overlap)
        .map(|(_, area)| area);
    let area = best
        .or_else(|| usable.get(preferred).copied())
        .or_else(|| usable.first().copied())?;
    let width = bounds.width.min(area.width);
    let height = bounds.height.min(area.height);
    let max_x = i64::from(area.x) + i64::from(area.width) - i64::from(width);
    let max_y = i64::from(area.y) + i64::from(area.height) - i64::from(height);
    let x = i64::from(bounds.x).clamp(i64::from(area.x), max_x.max(i64::from(area.x)));
    let y = i64::from(bounds.y).clamp(i64::from(area.y), max_y.max(i64::from(area.y)));
    Some(WindowBounds {
        x: x as i32,
        y: y as i32,
        width,
        height,
    })
}

fn monitor_work_area(monitor: &Monitor) -> WorkArea {
    let area = monitor.work_area();
    WorkArea {
        x: area.position.x,
        y: area.position.y,
        width: area.size.width,
        height: area.size.height,
    }
}

fn resolve_bounds(window: &WebviewWindow, bounds: WindowBounds) -> Option<WindowBounds> {
    let monitors = window.available_monitors().unwrap_or_default();
    let areas: Vec<WorkArea> = monitors.iter().map(monitor_work_area).collect();
    let preferred = window
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|primary| {
            monitors.iter().position(|monitor| {
                monitor.position() == primary.position() && monitor.size() == primary.size()
            })
        })
        .unwrap_or(0);
    fit_bounds_to_work_areas(bounds, &areas, preferred)
}

fn apply_placement(app: &AppHandle, placement: Option<&WindowPlacement>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let (maximized, resolved) = match placement {
        Some(WindowPlacement {
            maximized,
            bounds: Some(bounds),
        }) => (*maximized, resolve_bounds(&window, *bounds)),
        // No saved placement, or a maximized-only record: open maximized.
        _ => (true, None),
    };
    if let Some(bounds) = resolved {
        let _ = window.unmaximize();
        let _ = window.set_position(PhysicalPosition::new(bounds.x, bounds.y));
        let _ = window.set_size(PhysicalSize::new(bounds.width, bounds.height));
    }
    if maximized {
        let _ = window.maximize();
    }
    with_tracker(|tracker| {
        tracker.last_normal = resolved;
        tracker.last_maximized = maximized;
    });
}

/// Apply the active profile's saved placement, or maximize when it has none.
pub fn restore_for_active_profile(app: &AppHandle) {
    let placement = app_data(app)
        .zip(profile_key(app))
        .and_then(|(data, key)| read_placement(&data, &key));
    apply_placement(app, placement.as_ref());
}

/// Remember the latest normal (unmaximized) window bounds in memory.
pub fn observe(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_minimized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let bounds = if maximized {
        None
    } else {
        current_bounds(&window)
    };
    with_tracker(|tracker| {
        tracker.last_maximized = maximized;
        if let Some(bounds) = bounds {
            tracker.last_normal = Some(bounds);
        }
    });
}

/// Persist the current window placement for the active profile.
pub fn save_current(app: &AppHandle) {
    let Some(key) = profile_key(app) else {
        return;
    };
    let Some(data) = app_data(app) else {
        return;
    };
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let minimized = window.is_minimized().unwrap_or(false);
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let maximized_now = window.is_maximized().unwrap_or(false);
    let captured = if minimized || fullscreen || maximized_now {
        None
    } else {
        current_bounds(&window)
    };
    let placement = with_tracker(|tracker| {
        if let Some(bounds) = captured {
            tracker.last_normal = Some(bounds);
        }
        let maximized = if minimized || fullscreen {
            tracker.last_maximized
        } else {
            tracker.last_maximized = maximized_now;
            maximized_now
        };
        WindowPlacement {
            maximized,
            bounds: tracker.last_normal,
        }
    });
    // Keep the previous record when the window could not be measured.
    if placement.bounds.is_none() {
        return;
    }
    let _ = write_placement(&data, &key, &placement);
}

/// Forget the window placement of a profile that was removed.
pub fn forget_profile(app: &AppHandle, profile_id: &str) {
    let Some(data) = app_data(app) else {
        return;
    };
    let _ = remove_placement(&data, profile_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("fsrs-window-state-{}", Uuid::new_v4()));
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

    fn bounds(x: i32, y: i32, width: u32, height: u32) -> WindowBounds {
        WindowBounds {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn placements_are_isolated_per_profile() {
        let temp = TempDir::new();
        let first = Uuid::new_v4().to_string();
        let second = Uuid::new_v4().to_string();
        let custom = WindowPlacement {
            maximized: false,
            bounds: Some(bounds(120, 80, 1300, 820)),
        };
        let maximized = WindowPlacement {
            maximized: true,
            bounds: Some(bounds(10, 20, 1000, 700)),
        };
        write_placement(temp.path(), &first, &custom).unwrap();
        write_placement(temp.path(), &second, &maximized).unwrap();
        assert_eq!(read_placement(temp.path(), &first), Some(custom));
        assert_eq!(read_placement(temp.path(), &second), Some(maximized));
        assert_eq!(read_placement(temp.path(), "missing"), None);

        remove_placement(temp.path(), &first).unwrap();
        assert_eq!(read_placement(temp.path(), &first), None);
        assert_eq!(read_placement(temp.path(), &second), Some(maximized));
    }

    #[test]
    fn corrupt_or_unknown_state_is_ignored() {
        let temp = TempDir::new();
        fs::write(temp.path().join(STATE_FILE), b"{not json").unwrap();
        assert_eq!(read_placement(temp.path(), "profile"), None);

        fs::write(
            temp.path().join(STATE_FILE),
            r#"{"version":99,"profiles":{"profile":{"maximized":false}}}"#,
        )
        .unwrap();
        assert_eq!(read_placement(temp.path(), "profile"), None);

        let placement = WindowPlacement {
            maximized: false,
            bounds: Some(bounds(0, 0, 1200, 800)),
        };
        write_placement(temp.path(), "profile", &placement).unwrap();
        assert_eq!(read_placement(temp.path(), "profile"), Some(placement));
    }

    #[test]
    fn missing_state_has_no_placement() {
        let temp = TempDir::new();
        assert_eq!(read_placement(temp.path(), "profile"), None);
        assert!(!temp.path().join(STATE_FILE).exists());
    }

    #[test]
    fn fitting_clamps_to_the_most_overlapping_monitor() {
        let areas = [
            WorkArea {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
            },
            WorkArea {
                x: 1920,
                y: 0,
                width: 2560,
                height: 1400,
            },
        ];
        let fitted = fit_bounds_to_work_areas(bounds(2000, 100, 2000, 1600), &areas, 0).unwrap();
        assert_eq!(fitted, bounds(2000, 0, 2000, 1400));

        let partially = fit_bounds_to_work_areas(bounds(1800, 500, 800, 600), &areas, 0).unwrap();
        assert_eq!(partially, bounds(1920, 500, 800, 600));
    }

    #[test]
    fn fitting_moves_an_offscreen_window_to_the_preferred_monitor() {
        let areas = [
            WorkArea {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
            },
            WorkArea {
                x: -1280,
                y: 0,
                width: 1280,
                height: 1024,
            },
        ];
        let fitted = fit_bounds_to_work_areas(bounds(5000, 4000, 1000, 700), &areas, 1).unwrap();
        assert_eq!(fitted, bounds(-1000, 324, 1000, 700));
    }

    #[test]
    fn fitting_rejects_tiny_or_missing_bounds() {
        let areas = [WorkArea {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
        }];
        assert_eq!(
            fit_bounds_to_work_areas(bounds(0, 0, 10, 10), &areas, 0),
            None
        );
        assert_eq!(
            fit_bounds_to_work_areas(bounds(-50, 30, 1200, 800), &[], 0),
            Some(bounds(-50, 30, 1200, 800))
        );
    }
}
