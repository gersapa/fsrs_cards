"""Media manifests and the incremental backup blob store.

A managed snapshot's media companion is a small metadata database. The images
live in a per-library content-addressed store shared by all snapshots; a JSON
manifest records each image's SHA-256, friendly live storage name, and size.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import sqlite3
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import TypeGuard

from fsrs_cards_api.infrastructure.media.blobs import validate_storage_name
from fsrs_cards_api.modules.maintenance.errors import BackupError

logger = logging.getLogger(__name__)

MANIFEST_VERSION = 1
_HASH_RE_LEN = 64


@dataclass(frozen=True, slots=True)
class ManifestBlob:
    sha256: str
    storage_name: str
    size: int


@dataclass(frozen=True, slots=True)
class MediaManifest:
    library_id: str
    blobs_root: str
    blobs: tuple[ManifestBlob, ...]
    layout: str = "hash"

    @property
    def total_bytes(self) -> int:
        return sum(blob.size for blob in self.blobs)


def media_manifest_path(library_backup: Path) -> Path:
    return library_backup.with_name(
        library_backup.name[: -len(".sqlite")] + ".media.manifest.json"
    )


def is_sha256(value: object) -> TypeGuard[str]:
    return (
        isinstance(value, str)
        and len(value) == _HASH_RE_LEN
        and all(character in "0123456789abcdef" for character in value)
    )


def _validate_relative_root(value: object) -> str | None:
    if not isinstance(value, str) or not value or "\\" in value:
        return None
    path = PurePosixPath(value)
    if path.is_absolute() or any(part in ("", ".", "..") for part in path.parts):
        return None
    return value


def read_manifest(path: Path) -> MediaManifest | None:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(payload, dict):
        return None
    if payload.get("version") != MANIFEST_VERSION:
        return None
    library_id = payload.get("library_id")
    blobs_root = _validate_relative_root(payload.get("blobs_root"))
    layout = payload.get("layout", "hash")
    raw_blobs = payload.get("blobs")
    if not isinstance(library_id, str) or blobs_root is None:
        return None
    if layout not in ("hash", "friendly"):
        return None
    if not isinstance(raw_blobs, list):
        return None
    blobs: list[ManifestBlob] = []
    seen: set[str] = set()
    for raw in raw_blobs:
        if not isinstance(raw, dict):
            return None
        sha256 = raw.get("sha256")
        storage_name = raw.get("storage_name")
        size = raw.get("size")
        if not is_sha256(sha256):
            return None
        if sha256 in seen:
            continue
        if not isinstance(size, int) or size < 0:
            return None
        if not isinstance(storage_name, str):
            return None
        try:
            validate_storage_name(storage_name)
        except ValueError:
            return None
        seen.add(sha256)
        blobs.append(
            ManifestBlob(
                sha256=sha256,
                storage_name=storage_name,
                size=size,
            )
        )
    return MediaManifest(
        library_id=library_id,
        blobs_root=blobs_root,
        blobs=tuple(blobs),
        layout=layout,
    )


def write_manifest(path: Path, manifest: MediaManifest) -> None:
    payload = {
        "version": MANIFEST_VERSION,
        "library_id": manifest.library_id,
        "blobs_root": manifest.blobs_root,
        "layout": manifest.layout,
        "blobs": [
            {
                "sha256": blob.sha256,
                "storage_name": blob.storage_name,
                "size": blob.size,
            }
            for blob in manifest.blobs
        ],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(
        dir=path.parent,
        prefix=".manifest-",
        suffix=".tmp",
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            json.dump(payload, stream, ensure_ascii=False, separators=(",", ":"))
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def manifest_from_database(
    database: Path,
    *,
    library_id: str,
    blobs_root: str,
    layout: str = "hash",
) -> MediaManifest:
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(
            f"{database.resolve().as_uri()}?mode=ro", uri=True, timeout=5
        )
        rows = connection.execute(
            "SELECT sha256, storage_name, byte_size FROM media_files "
            "WHERE storage_name IS NOT NULL ORDER BY created_at, media_id"
        ).fetchall()
    except sqlite3.Error as exc:
        logger.exception("could not read media metadata from %s", database)
        raise BackupError("could not read the media metadata") from exc
    finally:
        if connection is not None:
            connection.close()
    blobs: list[ManifestBlob] = []
    seen: set[str] = set()
    for sha256, storage_name, size in rows:
        sha_text = str(sha256)
        if not is_sha256(sha_text):
            raise BackupError("the media metadata contains an invalid hash")
        if sha_text in seen:
            continue
        try:
            validate_storage_name(str(storage_name))
        except ValueError as exc:
            raise BackupError("the media metadata contains an invalid file name") from exc
        if not isinstance(size, int) or size < 0:
            raise BackupError("the media metadata contains an invalid size")
        seen.add(sha_text)
        blobs.append(
            ManifestBlob(
                sha256=sha_text,
                storage_name=str(storage_name),
                size=size,
            )
        )
    return MediaManifest(
        library_id=library_id,
        blobs_root=blobs_root,
        blobs=tuple(blobs),
        layout=layout,
    )


def _table_exists(connection: sqlite3.Connection, name: str) -> bool:
    row = connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (name,),
    ).fetchone()
    return row is not None


def _columns(connection: sqlite3.Connection, name: str) -> set[str]:
    return {
        str(row[1])
        for row in connection.execute(f"PRAGMA table_info({name})")
    }


def _chunks(values: list[object], size: int = 500) -> list[list[object]]:
    return [values[index : index + size] for index in range(0, len(values), size)]


def merge_media_databases(target: Path, sources: list[Path]) -> None:
    """Merge sequential snapshots, letting later mutable metadata win.

    The snapshots straddle the main database snapshot: A is taken before it and
    B after it. Rows only in A are retained so the main snapshot cannot point
    at a missing media row; rows present in both take B's display name and tags.
    """
    if not sources:
        raise BackupError("no media metadata snapshots to merge")
    shutil.copy2(sources[0], target)
    columns = (
        "media_id, user_id, sha256, mime_type, original_name, byte_size, "
        "width, height, duration_ms, storage_name, created_at, deleted_at"
    )
    placeholders = ", ".join("?" for _ in range(12))
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(target)
        if "duration_ms" not in _columns(connection, "media_files"):
            connection.execute(
                "ALTER TABLE media_files ADD COLUMN duration_ms INTEGER"
            )
        versions = [
            int(
                connection.execute(
                    "SELECT schema_version FROM media_meta LIMIT 1"
                ).fetchone()[0]
            )
        ]
        has_target_tags = _table_exists(connection, "media_tags")
        for source in sources[1:]:
            extra = sqlite3.connect(
                f"{source.resolve().as_uri()}?mode=ro", uri=True, timeout=5
            )
            try:
                version_row = extra.execute(
                    "SELECT schema_version FROM media_meta LIMIT 1"
                ).fetchone()
                if version_row is not None:
                    versions.append(int(version_row[0]))
                has_duration = "duration_ms" in _columns(extra, "media_files")
                duration = "duration_ms" if has_duration else "NULL"
                rows = extra.execute(
                    "SELECT media_id, user_id, sha256, mime_type, original_name, "
                    f"byte_size, width, height, {duration}, storage_name, "
                    "created_at, deleted_at FROM media_files"
                ).fetchall()
                for row in rows:
                    updated = connection.execute(
                        "UPDATE media_files SET original_name=?, storage_name=?, "
                        "deleted_at=?, duration_ms=? WHERE media_id=?",
                        (row[4], row[9], row[11], row[8], row[0]),
                    )
                    if updated.rowcount == 0:
                        connection.execute(
                            f"INSERT INTO media_files ({columns}) "
                            f"VALUES ({placeholders})",
                            row,
                        )
                if has_target_tags and _table_exists(extra, "media_tags"):
                    media_ids = [row[0] for row in rows]
                    for chunk in _chunks(media_ids):
                        marks = ", ".join("?" for _ in chunk)
                        connection.execute(
                            f"DELETE FROM media_tags WHERE media_id IN ({marks})",
                            chunk,
                        )
                    tag_rows = extra.execute(
                        "SELECT user_id, media_id, tag, created_at FROM media_tags"
                    ).fetchall()
                    connection.executemany(
                        "INSERT OR IGNORE INTO media_tags "
                        "(user_id, media_id, tag, created_at) "
                        "VALUES (?, ?, ?, ?)",
                        tag_rows,
                    )
            finally:
                extra.close()
        # The target table follows the first snapshot's shape; when the sources
        # span schema versions, keep the marker low so the app rebuilds it.
        connection.execute(
            "UPDATE media_meta SET schema_version=?",
            (min(versions),),
        )
        connection.commit()
    except sqlite3.Error as exc:
        logger.exception("could not merge media metadata")
        raise BackupError("could not merge the media metadata") from exc
    finally:
        if connection is not None:
            connection.close()


def _safe_source(live_root: Path, storage_name: str) -> Path:
    try:
        validate_storage_name(storage_name)
    except ValueError as exc:
        raise BackupError("invalid media storage name") from exc
    return live_root.joinpath(*storage_name.split("/"))


def _copy_with_hash(source: Path, target: Path, expected: str, size: int) -> None:
    digest = hashlib.sha256()
    written = 0
    with source.open("rb") as reader, target.open("wb") as writer:
        while True:
            chunk = reader.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
            written += len(chunk)
            writer.write(chunk)
        writer.flush()
        os.fsync(writer.fileno())
    if written != size or digest.hexdigest() != expected:
        target.unlink(missing_ok=True)
        raise BackupError(
            f"the media file {source} does not match its recorded hash"
        )


def ensure_blobs(
    manifest: MediaManifest,
    *,
    live_root: Path,
    backup_root: Path,
) -> None:
    """Put every manifest image in the backup store, verifying new copies."""
    for blob in manifest.blobs:
        destination = backup_root / blob.sha256[:2] / blob.sha256
        if destination.is_file() and destination.stat().st_size == blob.size:
            continue
        source = _safe_source(live_root, blob.storage_name)
        if not source.is_file():
            raise BackupError(
                f"the image {blob.storage_name} is missing from the media library"
            )
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(
            f"{destination.name}.tmp-{uuid.uuid4().hex}"
        )
        try:
            try:
                os.link(source, temporary)
            except OSError:
                _copy_with_hash(source, temporary, blob.sha256, blob.size)
            os.replace(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)


def resolve_blobs_root(manifest: MediaManifest, manifest_path: Path) -> Path:
    root = manifest_path.parent.joinpath(*manifest.blobs_root.split("/")).resolve()
    base = manifest_path.parent.resolve()
    if base != root and base not in root.parents:
        raise BackupError("the media manifest points outside the backup folder")
    return root


def validate_manifest(
    manifest: MediaManifest,
    *,
    manifest_path: Path,
    expected_library_id: str | None,
) -> str | None:
    if expected_library_id is not None and manifest.library_id != expected_library_id:
        return "The backup belongs to a different library."
    try:
        root = resolve_blobs_root(manifest, manifest_path)
    except BackupError as exc:
        return str(exc)
    for blob in manifest.blobs:
        if manifest.layout == "friendly":
            target = root.joinpath(*blob.storage_name.split("/"))
        else:
            target = root / blob.sha256[:2] / blob.sha256
        try:
            if not target.is_file() or target.stat().st_size != blob.size:
                return f"The backup is missing the image {blob.storage_name}."
        except OSError:
            return f"The backup is missing the image {blob.storage_name}."
    return None


def sweep_blobs(
    backup_root: Path,
    manifests: list[MediaManifest],
) -> list[Path]:
    """Delete hash-named blobs no retained manifest references."""
    known = {blob.sha256 for manifest in manifests for blob in manifest.blobs}
    removed: list[Path] = []
    if not backup_root.is_dir():
        return removed
    for path in backup_root.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        relative = path.relative_to(backup_root)
        if len(relative.parts) != 2 or not is_sha256(relative.parts[1]):
            continue
        if relative.parts[1] in known:
            continue
        try:
            path.unlink()
            removed.append(path)
        except OSError:
            continue
    return removed


def copy_live_blobs_to_folder(
    manifest: MediaManifest,
    *,
    live_root: Path,
    destination_media_root: Path,
) -> None:
    """Copy/hardlink friendly-named live images into a portable folder."""
    for blob in manifest.blobs:
        source = _safe_source(live_root, blob.storage_name)
        if not source.is_file():
            raise BackupError(
                f"the image {blob.storage_name} is missing from the media library"
            )
        target = destination_media_root.joinpath(*blob.storage_name.split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(source, target)
        except OSError:
            temporary = target.with_name(f"{target.name}.tmp-{uuid.uuid4().hex}")
            try:
                _copy_with_hash(source, temporary, blob.sha256, blob.size)
                os.replace(temporary, target)
            finally:
                temporary.unlink(missing_ok=True)


def copy_manifest_blobs_to_portable(
    manifest: MediaManifest,
    *,
    backup_root: Path,
    destination_media_root: Path,
) -> None:
    """Materialize the friendly-named images in a portable folder."""
    for blob in manifest.blobs:
        source = backup_root / blob.sha256[:2] / blob.sha256
        if not source.is_file():
            raise BackupError(
                f"the backup image {blob.storage_name} is missing"
            )
        target = destination_media_root.joinpath(*blob.storage_name.split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(source, target)
        except OSError:
            temporary = target.with_name(f"{target.name}.tmp-{uuid.uuid4().hex}")
            try:
                _copy_with_hash(source, temporary, blob.sha256, blob.size)
                os.replace(temporary, target)
            finally:
                temporary.unlink(missing_ok=True)
