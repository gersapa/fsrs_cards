//! Media-aware restore: manifest validation and blob staging.

use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;
use uuid::Uuid;

use crate::backend::{media_backup_for, validate_backup_path};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MediaExpectation {
    None,
    Legacy,
    Current,
}

impl MediaExpectation {
    pub(crate) fn parse(value: &str) -> Result<Self, String> {
        match value {
            "none" => Ok(Self::None),
            "legacy" => Ok(Self::Legacy),
            "current" => Ok(Self::Current),
            _ => Err("invalid media expectation".into()),
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct ManifestBlob {
    pub(crate) sha256: String,
    pub(crate) storage_name: String,
    pub(crate) size: u64,
}

#[derive(Debug, Deserialize)]
pub(crate) struct MediaManifest {
    pub(crate) version: u32,
    pub(crate) library_id: String,
    pub(crate) blobs_root: String,
    pub(crate) layout: String,
    pub(crate) blobs: Vec<ManifestBlob>,
}

pub(crate) struct RestoreSource {
    pub(crate) main: PathBuf,
    pub(crate) media: Option<PathBuf>,
    pub(crate) manifest: Option<PathBuf>,
    pub(crate) blobs_root: Option<PathBuf>,
    pub(crate) manifest_data: Option<MediaManifest>,
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .chars()
            .all(|character| character.is_ascii_digit() || ('a'..='f').contains(&character))
}

fn valid_storage_name(value: &str) -> bool {
    if value.contains('\\') || value.contains('\0') || value.contains("..") {
        return false;
    }
    let parts: Vec<&str> = value.split('/').collect();
    parts.len() == 3
        && parts[0].len() == 4
        && parts[0].chars().all(|character| character.is_ascii_digit())
        && parts[1].len() == 2
        && parts[1].chars().all(|character| character.is_ascii_digit())
        && !parts[2].is_empty()
        && parts[2] != "."
}

fn storage_path(root: &Path, storage_name: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    for part in storage_name.split('/') {
        path.push(part);
    }
    path
}

fn manifest_for(main: &Path) -> PathBuf {
    let stem = main
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("library");
    main.with_file_name(format!("{stem}.media.manifest.json"))
}

pub(crate) fn live_blob_root(library: &Path) -> PathBuf {
    let stem = library
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("library");
    library.with_file_name(format!("{stem}.media"))
}

fn load_manifest(
    path: &Path,
    expected_library_id: Option<&str>,
    expected_layout: Option<&str>,
) -> Result<(MediaManifest, PathBuf), String> {
    let text = fs::read_to_string(path)
        .map_err(|error| format!("cannot read the media manifest: {error}"))?;
    let manifest: MediaManifest = serde_json::from_str(&text)
        .map_err(|error| format!("cannot parse the media manifest: {error}"))?;
    if manifest.version != 1 {
        return Err("unsupported media manifest version".into());
    }
    if let Some(expected) = expected_library_id {
        if !manifest.library_id.eq_ignore_ascii_case(expected) {
            return Err("the backup belongs to a different library".into());
        }
    }
    if manifest.layout != "hash" && manifest.layout != "friendly" {
        return Err("unsupported media layout".into());
    }
    if let Some(layout) = expected_layout {
        if manifest.layout != layout {
            return Err("unexpected media layout".into());
        }
    }
    if manifest.blobs_root.is_empty() || manifest.blobs_root.contains('\\') {
        return Err("invalid media blob folder".into());
    }
    let relative = Path::new(&manifest.blobs_root);
    if relative.is_absolute()
        || relative.components().any(|component| {
            matches!(
                component,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return Err("invalid media blob folder".into());
    }
    let base = path
        .parent()
        .ok_or_else(|| "cannot resolve the media manifest folder".to_string())?;
    let root = base.join(relative);
    let canonical_base = base
        .canonicalize()
        .map_err(|error| format!("cannot resolve the backup folder: {error}"))?;
    let canonical_root = if manifest.blobs.is_empty() {
        root
    } else {
        let resolved = root
            .canonicalize()
            .map_err(|error| format!("cannot resolve the media folder: {error}"))?;
        if !resolved.starts_with(&canonical_base) {
            return Err("the media manifest points outside the backup folder".into());
        }
        resolved
    };
    for blob in &manifest.blobs {
        if !is_sha256(&blob.sha256) || !valid_storage_name(&blob.storage_name) {
            return Err("the media manifest contains an invalid image name".into());
        }
        let source = if manifest.layout == "friendly" {
            storage_path(&canonical_root, &blob.storage_name)
        } else {
            canonical_root.join(&blob.sha256[..2]).join(&blob.sha256)
        };
        let metadata = fs::metadata(&source)
            .map_err(|_| format!("the backup is missing the image {}", blob.storage_name))?;
        if !metadata.is_file() || metadata.len() != blob.size {
            return Err(format!(
                "the backup is missing the image {}",
                blob.storage_name
            ));
        }
    }
    Ok((manifest, canonical_root))
}

pub(crate) fn resolve_restore_source(
    library: &Path,
    path: &Path,
    is_folder: bool,
    expectation: MediaExpectation,
    expected_library_id: Option<&str>,
) -> Result<RestoreSource, String> {
    let (main, media, manifest) = if is_folder {
        (
            path.join("library.sqlite"),
            Some(path.join("library.media.sqlite")),
            Some(path.join("media-manifest.json")),
        )
    } else {
        (
            path.to_path_buf(),
            Some(media_backup_for(path)),
            Some(manifest_for(path)),
        )
    };
    let main_text = main
        .to_str()
        .ok_or_else(|| "the backup path is not valid text".to_string())?;
    let main = validate_backup_path(library, main_text)?;
    if !main.is_file() {
        return Err("the selected backup is not a file".into());
    }
    match expectation {
        MediaExpectation::None => Ok(RestoreSource {
            main,
            media: None,
            manifest: None,
            blobs_root: None,
            manifest_data: None,
        }),
        MediaExpectation::Legacy => {
            let media = media.ok_or_else(|| "the backup has no media companion".to_string())?;
            if !media.is_file() {
                return Err("the backup has no media companion".into());
            }
            Ok(RestoreSource {
                main,
                media: Some(media),
                manifest: None,
                blobs_root: None,
                manifest_data: None,
            })
        }
        MediaExpectation::Current => {
            let media = media.ok_or_else(|| "the backup has no media companion".to_string())?;
            if !media.is_file() {
                return Err("the backup has no media companion".into());
            }
            let manifest =
                manifest.ok_or_else(|| "the backup has no media manifest".to_string())?;
            let layout = if is_folder {
                Some("friendly")
            } else {
                Some("hash")
            };
            let (manifest_data, blobs_root) =
                load_manifest(&manifest, expected_library_id, layout)?;
            Ok(RestoreSource {
                main,
                media: Some(media),
                manifest: Some(manifest),
                blobs_root: Some(blobs_root),
                manifest_data: Some(manifest_data),
            })
        }
    }
}

pub(crate) fn stage_restore(source: &RestoreSource, stage_dir: &Path) -> Result<PathBuf, String> {
    let main = stage_dir.join("backup.sqlite");
    fs::copy(&source.main, &main).map_err(|error| format!("cannot stage the backup: {error}"))?;
    if let Some(media) = &source.media {
        fs::copy(media, media_backup_for(&main))
            .map_err(|error| format!("cannot stage the media backup: {error}"))?;
    }
    if let Some(manifest) = &source.manifest {
        fs::copy(manifest, stage_dir.join("media-manifest.json"))
            .map_err(|error| format!("cannot stage the media manifest: {error}"))?;
    }
    Ok(main)
}

pub(crate) fn install_blobs(
    manifest: &MediaManifest,
    blobs_root: &Path,
    live_root: &Path,
) -> Result<Option<PathBuf>, String> {
    let old = if live_root.exists() {
        let backup = live_root.with_file_name(format!("restore-blobs-{}", Uuid::new_v4().simple()));
        fs::rename(live_root, &backup)
            .map_err(|error| format!("cannot move the current image folder aside: {error}"))?;
        Some(backup)
    } else {
        None
    };
    let result = (|| -> Result<(), String> {
        fs::create_dir_all(live_root)
            .map_err(|error| format!("cannot create the restored image folder: {error}"))?;
        for blob in &manifest.blobs {
            let source = if manifest.layout == "friendly" {
                storage_path(blobs_root, &blob.storage_name)
            } else {
                blobs_root.join(&blob.sha256[..2]).join(&blob.sha256)
            };
            let target = storage_path(live_root, &blob.storage_name);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)
                    .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
            }
            if fs::hard_link(&source, &target).is_err() {
                fs::copy(&source, &target).map_err(|error| {
                    format!("cannot restore the image {}: {error}", blob.storage_name)
                })?;
            }
            let metadata = fs::metadata(&target).map_err(|error| {
                format!(
                    "cannot read the restored image {}: {error}",
                    blob.storage_name
                )
            })?;
            if metadata.len() != blob.size {
                return Err(format!(
                    "the restored image {} has the wrong size",
                    blob.storage_name
                ));
            }
        }
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_dir_all(live_root);
        if let Some(old) = &old {
            let _ = fs::rename(old, live_root);
        }
        return Err(error);
    }
    Ok(old)
}

pub(crate) fn rollback_blobs(live_root: &Path, old: &Option<PathBuf>) {
    let _ = fs::remove_dir_all(live_root);
    if let Some(old) = old {
        let _ = fs::rename(old, live_root);
    }
}

pub(crate) fn discard_blobs(old: &Option<PathBuf>) {
    if let Some(old) = old {
        let _ = fs::remove_dir_all(old);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root() -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("fsrs-restore-media-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn validates_hashes_and_friendly_storage_names() {
        assert!(is_sha256(&"a".repeat(64)));
        assert!(!is_sha256(&"A".repeat(64)));
        assert!(!is_sha256("abc"));
        assert!(valid_storage_name("2026/11/20261110-heart_chambers.png"));
        for invalid in [
            "../2026/11/x.png",
            "2026/11/../x.png",
            "2026/11",
            "2026/11/x\\y.png",
            "/2026/11/x.png",
        ] {
            assert!(!valid_storage_name(invalid), "{invalid}");
        }
    }

    #[test]
    fn installs_blobs_and_can_roll_back_the_previous_root() {
        let root = temp_root();
        let sha = "a".repeat(64);
        let store = root.join("store");
        fs::create_dir_all(store.join(&sha[..2])).unwrap();
        fs::write(store.join(&sha[..2]).join(&sha), b"img").unwrap();
        let live = root.join("live");
        fs::create_dir_all(&live).unwrap();
        fs::write(live.join("old.txt"), b"old").unwrap();
        let manifest = MediaManifest {
            version: 1,
            library_id: "id".into(),
            blobs_root: "store".into(),
            layout: "hash".into(),
            blobs: vec![ManifestBlob {
                sha256: sha.clone(),
                storage_name: "2026/11/20261110-x.png".into(),
                size: 3,
            }],
        };

        let old = install_blobs(&manifest, &store, &live).unwrap();

        assert_eq!(
            fs::read(live.join("2026/11/20261110-x.png")).unwrap(),
            b"img"
        );
        assert!(old.as_ref().unwrap().join("old.txt").is_file());

        rollback_blobs(&live, &old);
        assert!(live.join("old.txt").is_file());
        assert!(!live.join("2026/11/20261110-x.png").exists());
        let _ = fs::remove_dir_all(root);
    }
}
