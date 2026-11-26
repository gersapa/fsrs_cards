"""Online SQLite library snapshots, retention, and portable copies.

A library is a main SQLite file plus, when images exist, a media companion.
Current desktop media companions are small metadata databases; image bytes live
in a content-addressed blob root and are copied into backups incrementally by a
manifest. Legacy companions that still contain BLOB images are snapshotted as a
pair and migrate on restore.

The service resolves its folder per operation so a profile's backup preference
can change without rebuilding the composition root. A preferred folder that is
not usable raises ``InvalidBackupRequest``; desktop startup falls back to the
library-adjacent folder instead of blocking launch.

A user-chosen folder can contain snapshots from other libraries. Listings and
daily pruning therefore compare each file's ``library_meta.library_id`` with the
open library, and validation refuses a foreign snapshot.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sqlite3
import tempfile
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fsrs_core.kernel.clock import Clock

from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore
from fsrs_cards_api.infrastructure.media.store import (
    MEDIA_BLOB_SCHEMA_VERSION,
    MEDIA_SCHEMA_VERSION,
)
from fsrs_cards_api.modules.maintenance.errors import (
    BackupConflict,
    BackupError,
    InvalidBackupRequest,
)
from fsrs_cards_api.modules.maintenance.settings import (
    AUTOMATIC_REASONS,
    TIERS,
    BackupSettings,
)
from fsrs_cards_api.modules.media.models import MediaIndexRow

from .media import (
    MediaManifest,
    copy_live_blobs_to_folder,
    ensure_blobs,
    manifest_from_database,
    media_manifest_path,
    merge_media_databases,
    read_manifest,
    sweep_blobs,
    validate_manifest,
    write_manifest,
)

logger = logging.getLogger(__name__)

REASONS = ("auto", "daily", "pre-migration", "manual", "pre-restore")
PUBLIC_REASONS = ("manual", "pre-restore")
BACKUP_MARKER = ".fsrs-backup.json"

_NAME_RE = re.compile(
    r"^library-(\d{8})-(\d{6})-(auto|daily|pre-migration|manual|pre-restore)"
    r"(?:-\d+)?\.sqlite$"
)


@dataclass(frozen=True, slots=True)
class BackupEntry:
    name: str
    path: Path
    reason: str
    created_at: datetime
    size_bytes: int
    schema_version: int | None
    media_size_bytes: int | None = None
    media_format: str = "none"
    media_blob_count: int | None = None
    media_blob_bytes: int | None = None
    tiers: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class BackupInspection:
    path: Path
    valid: bool
    error: str | None = None
    schema_version: int | None = None
    size_bytes: int | None = None
    media_size_bytes: int | None = None
    is_folder: bool = False
    library_id: str | None = None
    media_format: str = "none"
    media_blob_count: int | None = None
    media_blob_bytes: int | None = None


def media_backup_path(library_backup: Path) -> Path:
    """The paired media snapshot path for a main snapshot path."""
    return library_backup.with_name(
        library_backup.name[: -len(".sqlite")] + ".media.sqlite"
    )


def _dated_export_target(parent: Path, now: datetime) -> Path:
    base = f"library-{now:%Y%m%d-%H%M%S}-manual"
    candidate = parent / base
    number = 2
    while candidate.exists():
        candidate = parent / f"{base}-{number}"
        number += 1
    return candidate


def _sidecar(path: Path, suffix: str) -> Path:
    return Path(f"{path}-{suffix}")


def _parse_optional_moment(value: object) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            return None
    else:
        return None
    return moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)


def _normalized(path: Path) -> str:
    return os.path.normcase(str(path.expanduser().resolve()))


class BackupService:
    def __init__(
        self,
        library_path: Path,
        clock: Clock,
        *,
        backup_dir: Path | None = None,
        media_library_path: Path | None = None,
        media_blob_root: Path | None = None,
        media_blob_lock: threading.RLock | None = None,
        backup_lock: threading.RLock | None = None,
    ) -> None:
        self.library_path = library_path.expanduser().resolve()
        self.media_library_path = (
            media_library_path.expanduser().resolve()
            if media_library_path is not None
            else None
        )
        self.media_blob_root = (
            media_blob_root.expanduser().resolve()
            if media_blob_root is not None
            else None
        )
        self.backup_dir = (
            backup_dir.expanduser().resolve()
            if backup_dir is not None
            else self.library_path.parent / "backups"
        )
        self._clock = clock
        self._live_id: str | None | object = _UNREAD
        self._media_lock = media_blob_lock or threading.RLock()
        self._backup_lock = backup_lock or threading.RLock()

    # -- snapshots ---------------------------------------------------------

    def create(
        self,
        reason: str,
        *,
        backup_dir: Path | None = None,
    ) -> BackupEntry:
        if reason not in REASONS:
            raise BackupError(f"unknown backup reason: {reason}")
        if not self.library_path.is_file():
            raise BackupError("the library file does not exist")

        with self._backup_lock:
            target_dir = self._target_directory(backup_dir, create=True)
            now = self._clock.now_utc().replace(microsecond=0)
            final_path = self._next_path(target_dir, reason, now)
            media_meta = (
                self._read_media_meta(self.media_library_path)
                if self.media_library_path is not None
                else None
            )
            if (
                media_meta is not None
                and media_meta[0] >= MEDIA_BLOB_SCHEMA_VERSION
                and self.media_blob_root is None
            ):
                raise BackupError(
                    "the media library uses the file-backed store but no image "
                    "folder is available"
                )
            if self._uses_blob_media():
                return self._create_blob_snapshot(
                    reason,
                    target_dir,
                    final_path,
                    now,
                )
            return self._create_file_snapshot(
                reason,
                target_dir,
                final_path,
                now,
            )

    def _create_file_snapshot(
        self,
        reason: str,
        target_dir: Path,
        final_path: Path,
        now: datetime,
    ) -> BackupEntry:
        temp_path = self._temporary_path(target_dir, "backup")
        media_final: Path | None = None
        media_temp: Path | None = None
        media_size: int | None = None
        media_format = "none"
        try:
            self._snapshot(self.library_path, temp_path)
            self._verify(temp_path)
            if (
                self.media_library_path is not None
                and self.media_library_path.is_file()
            ):
                media_format = self._media_format_for_media_db(
                    self.media_library_path
                )
                media_final = media_backup_path(final_path)
                media_temp = self._temporary_path(target_dir, "media")
                self._snapshot(self.media_library_path, media_temp)
                self._verify(media_temp)
                media_size = media_temp.stat().st_size
            if media_temp is not None and media_final is not None:
                os.replace(media_temp, media_final)
            os.replace(temp_path, final_path)
        except BackupError:
            raise
        except (sqlite3.Error, OSError) as exc:
            final_path.unlink(missing_ok=True)
            if media_final is not None:
                media_final.unlink(missing_ok=True)
            raise BackupError(f"could not create backup: {exc}") from exc
        finally:
            temp_path.unlink(missing_ok=True)
            if media_temp is not None:
                media_temp.unlink(missing_ok=True)

        return BackupEntry(
            name=final_path.name,
            path=final_path,
            reason=reason,
            created_at=now,
            size_bytes=final_path.stat().st_size,
            schema_version=self._read_schema(final_path),
            media_size_bytes=media_size,
            media_format=media_format,
        )

    def _create_blob_snapshot(
        self,
        reason: str,
        target_dir: Path,
        final_path: Path,
        now: datetime,
    ) -> BackupEntry:
        assert self.media_library_path is not None
        assert self.media_blob_root is not None
        library_id = self.library_id
        if library_id is None:
            raise BackupError(
                "the library identity is unavailable; the media backup cannot be scoped"
            )
        blob_root = target_dir / "media-blobs" / library_id
        manifest_root = f"media-blobs/{library_id}"
        media_final = media_backup_path(final_path)
        manifest_final = media_manifest_path(final_path)
        temp_main = self._temporary_path(target_dir, "backup")
        temp_a = self._temporary_path(target_dir, "media-a")
        temp_b = self._temporary_path(target_dir, "media-b")
        temp_merged = self._temporary_path(target_dir, "media-merged")
        temp_manifest = self._temporary_path(target_dir, "manifest")
        try:
            with self._media_lock:
                self._snapshot(self.media_library_path, temp_a)
                self._verify(temp_a)
                manifest_a = manifest_from_database(
                    temp_a,
                    library_id=library_id,
                    blobs_root=manifest_root,
                )
                ensure_blobs(
                    manifest_a,
                    live_root=self.media_blob_root,
                    backup_root=blob_root,
                )

            self._snapshot(self.library_path, temp_main)
            self._verify(temp_main)

            with self._media_lock:
                self._snapshot(self.media_library_path, temp_b)
                self._verify(temp_b)
                manifest_b = manifest_from_database(
                    temp_b,
                    library_id=library_id,
                    blobs_root=manifest_root,
                )
                ensure_blobs(
                    manifest_b,
                    live_root=self.media_blob_root,
                    backup_root=blob_root,
                )

            merge_media_databases(temp_merged, [temp_a, temp_b])
            self._verify(temp_merged)
            manifest = manifest_from_database(
                temp_merged,
                library_id=library_id,
                blobs_root=manifest_root,
            )
            write_manifest(temp_manifest, manifest)

            os.replace(temp_merged, media_final)
            os.replace(temp_manifest, manifest_final)
            try:
                os.replace(temp_main, final_path)
            except OSError:
                media_final.unlink(missing_ok=True)
                manifest_final.unlink(missing_ok=True)
                raise
        except BackupError:
            raise
        except (sqlite3.Error, OSError) as exc:
            final_path.unlink(missing_ok=True)
            media_final.unlink(missing_ok=True)
            manifest_final.unlink(missing_ok=True)
            raise BackupError(f"could not create backup: {exc}") from exc
        finally:
            for temporary in (
                temp_main,
                temp_a,
                temp_b,
                temp_merged,
                temp_manifest,
            ):
                temporary.unlink(missing_ok=True)

        return BackupEntry(
            name=final_path.name,
            path=final_path,
            reason=reason,
            created_at=now,
            size_bytes=final_path.stat().st_size,
            schema_version=self._read_schema(final_path),
            media_size_bytes=media_final.stat().st_size,
            media_format="current",
            media_blob_count=len(manifest.blobs),
            media_blob_bytes=manifest.total_bytes,
        )

    def export(
        self,
        destination: str | Path,
        *,
        overwrite: bool = False,
        dated: bool = False,
    ) -> BackupEntry:
        """Write a self-contained backup folder.

        With ``dated=True`` the destination is a parent folder and the copy is
        written into a fresh ``library-YYYYMMDD-HHMMSS-manual`` child folder.
        """
        if not self.library_path.is_file():
            raise BackupError("the library file does not exist")
        now = self._clock.now_utc().replace(microsecond=0)
        target = Path(destination).expanduser()
        if not target.is_absolute():
            raise InvalidBackupRequest("choose a full destination folder path")
        target = target.resolve()
        if dated:
            if target.exists() and not target.is_dir():
                raise InvalidBackupRequest(
                    "the external backup location is not a folder"
                )
            target = _dated_export_target(target, now)
        live_paths = [self.library_path]
        if self.media_library_path is not None:
            live_paths.append(self.media_library_path)
        if self.media_blob_root is not None:
            live_paths.append(self.media_blob_root)
        for live in live_paths:
            if target == live or target in live.parents:
                raise InvalidBackupRequest(
                    "choose a folder that does not contain the open library"
                )
        if any(
            self._is_live(target / name)
            for name in ("library.sqlite", "library.media.sqlite")
        ):
            raise InvalidBackupRequest(
                "choose a folder that does not contain the open library"
            )
        if (
            self.media_blob_root is not None
            and self.media_blob_root in target.parents
        ):
            raise InvalidBackupRequest(
                "choose a folder outside the live media library"
            )
        if target.exists() and not target.is_dir():
            raise InvalidBackupRequest("the destination is not a folder")
        if target.is_dir() and any(target.iterdir()):
            if not overwrite:
                raise BackupConflict("the destination folder is not empty")
            if not (target / BACKUP_MARKER).is_file():
                raise BackupConflict(
                    "refusing to overwrite a folder that is not a marked backup"
                )
            shutil.rmtree(target)
        target.mkdir(parents=True, exist_ok=True)
        with self._backup_lock:
            media_meta = (
                self._read_media_meta(self.media_library_path)
                if self.media_library_path is not None
                else None
            )
            if (
                media_meta is not None
                and media_meta[0] >= MEDIA_BLOB_SCHEMA_VERSION
                and self.media_blob_root is None
            ):
                raise BackupError(
                    "the media library uses the file-backed store but no image "
                    "folder is available"
                )
            if self._uses_blob_media():
                entry = self._export_blob_folder(target, now)
            else:
                entry = self._export_file_folder(target, now)
            self._write_marker(target)
            return entry

    def _write_marker(self, target: Path) -> None:
        marker = {
            "format": "fsrs-backup-folder",
            "version": 1,
            "library_id": self.library_id,
        }
        try:
            (target / BACKUP_MARKER).write_text(
                json.dumps(marker), encoding="utf-8"
            )
        except OSError as exc:
            raise BackupError(
                f"could not write the backup marker: {exc}"
            ) from exc

    def _export_file_folder(self, target: Path, now: datetime) -> BackupEntry:
        main_final = target / "library.sqlite"
        media_final = target / "library.media.sqlite"
        temp_main = self._temporary_path(target, "export-main")
        temp_media: Path | None = None
        media_size: int | None = None
        media_format = "none"
        try:
            self._snapshot(self.library_path, temp_main)
            self._verify(temp_main)
            if (
                self.media_library_path is not None
                and self.media_library_path.is_file()
            ):
                media_format = self._media_format_for_media_db(
                    self.media_library_path
                )
                temp_media = self._temporary_path(target, "export-media")
                self._snapshot(self.media_library_path, temp_media)
                self._verify(temp_media)
                media_size = temp_media.stat().st_size
            if temp_media is not None:
                os.replace(temp_media, media_final)
            os.replace(temp_main, main_final)
        except BackupError:
            raise
        except (sqlite3.Error, OSError) as exc:
            raise BackupError(f"could not write the backup folder: {exc}") from exc
        finally:
            temp_main.unlink(missing_ok=True)
            if temp_media is not None:
                temp_media.unlink(missing_ok=True)
        return BackupEntry(
            name=target.name,
            path=target,
            reason="manual",
            created_at=now,
            size_bytes=main_final.stat().st_size,
            schema_version=self._read_schema(main_final),
            media_size_bytes=media_size,
            media_format=media_format,
        )

    def _export_blob_folder(self, target: Path, now: datetime) -> BackupEntry:
        assert self.media_library_path is not None
        assert self.media_blob_root is not None
        library_id = self.library_id
        if library_id is None:
            raise BackupError("the library identity is unavailable")
        main_final = target / "library.sqlite"
        media_final = target / "library.media.sqlite"
        manifest_final = target / "media-manifest.json"
        media_root = target / "media"
        temp_main = self._temporary_path(target, "export-main")
        temp_a = self._temporary_path(target, "export-media-a")
        temp_b = self._temporary_path(target, "export-media-b")
        temp_merged = self._temporary_path(target, "export-media-merged")
        temp_manifest = self._temporary_path(target, "export-manifest")
        try:
            with self._media_lock:
                self._snapshot(self.media_library_path, temp_a)
                self._verify(temp_a)
            self._snapshot(self.library_path, temp_main)
            self._verify(temp_main)
            with self._media_lock:
                self._snapshot(self.media_library_path, temp_b)
                self._verify(temp_b)
            merge_media_databases(temp_merged, [temp_a, temp_b])
            self._verify(temp_merged)
            manifest = manifest_from_database(
                temp_merged,
                library_id=library_id,
                blobs_root="media",
                layout="friendly",
            )
            copy_live_blobs_to_folder(
                manifest,
                live_root=self.media_blob_root,
                destination_media_root=media_root,
            )
            MediaBlobStore(media_root).write_index(
                self._index_rows(temp_merged)
            )
            write_manifest(temp_manifest, manifest)
            os.replace(temp_merged, media_final)
            os.replace(temp_manifest, manifest_final)
            os.replace(temp_main, main_final)
        except BackupError:
            raise
        except (sqlite3.Error, OSError) as exc:
            raise BackupError(f"could not write the backup folder: {exc}") from exc
        finally:
            for temporary in (
                temp_main,
                temp_a,
                temp_b,
                temp_merged,
                temp_manifest,
            ):
                temporary.unlink(missing_ok=True)
        return BackupEntry(
            name=target.name,
            path=target,
            reason="manual",
            created_at=now,
            size_bytes=main_final.stat().st_size,
            schema_version=self._read_schema(main_final),
            media_size_bytes=media_final.stat().st_size,
            media_format="current",
            media_blob_count=len(manifest.blobs),
            media_blob_bytes=manifest.total_bytes,
        )

    # -- inspection --------------------------------------------------------

    def inspect(self, source: str | Path) -> BackupInspection:
        """Check an arbitrary backup before a desktop restore."""
        candidate = Path(source).expanduser()
        if not candidate.is_absolute():
            return self._invalid(
                candidate,
                "Choose the backup by its full path.",
            )
        try:
            path = candidate.resolve(strict=True)
        except OSError as exc:
            return self._invalid(
                candidate, f"The backup is not available: {exc}"
            )
        if path.is_dir():
            return self._inspect_folder(path)
        return self._inspect_file(path)

    def _inspect_file(self, path: Path) -> BackupInspection:
        if self._is_live(path):
            return self._invalid(
                path, "Choose a backup file, not a file in the open library."
            )
        if path.suffix.lower() != ".sqlite":
            return self._invalid(path, "Choose a .sqlite backup file.")
        main = self._inspect_main(path)
        if main.error is not None:
            return main
        assert main.schema_version is not None
        media = media_backup_path(path)
        media_size: int | None = None
        media_format = "none"
        count: int | None = None
        blob_bytes: int | None = None
        if media.is_file():
            try:
                media_size = media.stat().st_size
            except OSError:
                media_size = None
            media_meta = self._read_media_meta(media)
            if media_meta is None:
                return self._invalid(
                    path,
                    "The media companion is not a valid media database.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                )
            version, media_library_id = media_meta
            if version < 1 or version > MEDIA_SCHEMA_VERSION:
                return self._invalid(
                    path,
                    "The media companion has an unsupported schema version.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                )
            if media_library_id is None:
                return self._invalid(
                    path,
                    "The media companion has no library identity.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                )
            if (
                main.library_id is not None
                and main.library_id != media_library_id
            ):
                return self._invalid(
                    path,
                    "The media companion belongs to another library.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                )
            if version == 1:
                problem = self._media_integrity_problem(media)
                if problem is not None:
                    return self._invalid(
                        path,
                        problem,
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                    )
                media_format = "legacy"
            else:
                manifest_path = media_manifest_path(path)
                manifest = read_manifest(manifest_path)
                if manifest is None:
                    return self._invalid(
                        path,
                        "The backup media manifest is missing or unreadable.",
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                    )
                problem = validate_manifest(
                    manifest,
                    manifest_path=manifest_path,
                    expected_library_id=main.library_id,
                )
                if problem is not None:
                    return self._invalid(
                        path,
                        problem,
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                    )
                media_format = "current"
                count = len(manifest.blobs)
                blob_bytes = manifest.total_bytes
        return BackupInspection(
            path=path,
            valid=True,
            schema_version=main.schema_version,
            size_bytes=main.size_bytes,
            media_size_bytes=media_size,
            library_id=main.library_id,
            media_format=media_format,
            media_blob_count=count,
            media_blob_bytes=blob_bytes,
        )

    def _inspect_folder(self, folder: Path) -> BackupInspection:
        main_path = folder / "library.sqlite"
        media_path = folder / "library.media.sqlite"
        manifest_path = folder / "media-manifest.json"
        if not main_path.is_file():
            return self._invalid(
                folder,
                "The folder does not contain a library.sqlite backup.",
                is_folder=True,
            )
        main = self._inspect_main(main_path)
        if main.error is not None:
            return self._invalid(
                folder,
                main.error,
                schema_version=main.schema_version,
                size_bytes=main.size_bytes,
                is_folder=True,
                library_id=main.library_id,
            )
        media_size: int | None = None
        media_format = "none"
        count: int | None = None
        blob_bytes: int | None = None
        if media_path.is_file():
            try:
                media_size = media_path.stat().st_size
            except OSError:
                media_size = None
            media_meta = self._read_media_meta(media_path)
            if media_meta is None:
                return self._invalid(
                    folder,
                    "The folder media database is not valid.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                    is_folder=True,
                    library_id=main.library_id,
                )
            version, media_library_id = media_meta
            if version < 1 or version > MEDIA_SCHEMA_VERSION:
                return self._invalid(
                    folder,
                    "The folder media database has an unsupported schema version.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                    is_folder=True,
                    library_id=main.library_id,
                )
            if media_library_id is None:
                return self._invalid(
                    folder,
                    "The folder media database has no library identity.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                    is_folder=True,
                    library_id=main.library_id,
                )
            if (
                main.library_id is not None
                and main.library_id != media_library_id
            ):
                return self._invalid(
                    folder,
                    "The folder media database belongs to another library.",
                    schema_version=main.schema_version,
                    size_bytes=main.size_bytes,
                    media_size_bytes=media_size,
                    is_folder=True,
                    library_id=main.library_id,
                )
            if version == 1:
                problem = self._media_integrity_problem(media_path)
                if problem is not None:
                    return self._invalid(
                        folder,
                        problem,
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                        is_folder=True,
                        library_id=main.library_id,
                    )
                media_format = "legacy"
            else:
                manifest = read_manifest(manifest_path)
                if manifest is None:
                    return self._invalid(
                        folder,
                        "The folder media manifest is missing or unreadable.",
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                        is_folder=True,
                        library_id=main.library_id,
                    )
                problem = validate_manifest(
                    manifest,
                    manifest_path=manifest_path,
                    expected_library_id=main.library_id,
                )
                if problem is not None:
                    return self._invalid(
                        folder,
                        problem,
                        schema_version=main.schema_version,
                        size_bytes=main.size_bytes,
                        media_size_bytes=media_size,
                        is_folder=True,
                        library_id=main.library_id,
                    )
                media_format = "current"
                count = len(manifest.blobs)
                blob_bytes = manifest.total_bytes
        return BackupInspection(
            path=folder,
            valid=True,
            schema_version=main.schema_version,
            size_bytes=main.size_bytes,
            media_size_bytes=media_size,
            is_folder=True,
            library_id=main.library_id,
            media_format=media_format,
            media_blob_count=count,
            media_blob_bytes=blob_bytes,
        )

    def _inspect_main(self, path: Path) -> BackupInspection:
        try:
            size = path.stat().st_size
        except OSError as exc:
            return self._invalid(path, f"The backup file could not be read: {exc}")
        meta = self._read_meta(path)
        if meta is None:
            return self._invalid(
                path,
                "This file is not an FSRS Cards library.",
                size_bytes=size,
            )
        version, library_id = meta
        if version < 1:
            return self._invalid(
                path,
                "The backup has no usable schema version.",
                schema_version=version,
                size_bytes=size,
            )
        if version > EXPECTED_SCHEMA_VERSION:
            return self._invalid(
                path,
                (
                    "This backup was made by a newer version of FSRS Cards "
                    f"(schema {version}; this app supports "
                    f"{EXPECTED_SCHEMA_VERSION})."
                ),
                schema_version=version,
                size_bytes=size,
            )
        if not self._has_expected_tables(path):
            return self._invalid(
                path,
                "This file is missing the FSRS Cards library tables.",
                schema_version=version,
                size_bytes=size,
            )
        live_id = self.library_id
        if library_id is None:
            return self._invalid(
                path,
                "This backup has no library identity and cannot be verified.",
                schema_version=version,
                size_bytes=size,
            )
        if live_id is None:
            return self._invalid(
                path,
                "The open library has no identity; the backup cannot be verified.",
                schema_version=version,
                size_bytes=size,
            )
        if library_id != live_id:
            return self._invalid(
                path,
                "This backup belongs to a different library.",
                schema_version=version,
                size_bytes=size,
            )
        return BackupInspection(
            path=path,
            valid=True,
            schema_version=version,
            size_bytes=size,
            library_id=library_id,
        )

    # -- listing and retention --------------------------------------------

    def list_backups(
        self,
        *,
        backup_dir: Path | None = None,
    ) -> list[BackupEntry]:
        directory = self._target_directory(backup_dir, create=False)
        if not directory.is_dir():
            return []
        try:
            candidates = list(directory.iterdir())
        except OSError:
            logger.warning("Could not read the backup folder %s", directory)
            return []
        live_id = self.library_id
        entries: list[BackupEntry] = []
        for path in candidates:
            parsed = self._parse_name(path.name)
            if parsed is None or not path.is_file():
                continue
            meta = self._read_meta(path)
            if meta is None:
                continue
            schema_version, library_id = meta
            if live_id is not None and library_id != live_id:
                continue
            created_at, reason = parsed
            try:
                size = path.stat().st_size
            except OSError:
                continue
            media_format, media_size, count, blob_bytes = self._media_entry_info(
                path
            )
            entries.append(
                BackupEntry(
                    name=path.name,
                    path=path,
                    reason=reason,
                    created_at=created_at,
                    size_bytes=size,
                    schema_version=schema_version,
                    media_size_bytes=media_size,
                    media_format=media_format,
                    media_blob_count=count,
                    media_blob_bytes=blob_bytes,
                )
            )
        entries.sort(key=lambda entry: (entry.created_at, entry.name), reverse=True)
        return entries

    def automatic_due(
        self,
        settings: BackupSettings,
        *,
        backup_dir: Path | None = None,
    ) -> bool:
        """Report whether an automatic snapshot is due without listing all of them.

        Only snapshots created inside the interval window can be the newest, so
        older files are skipped by filename before any database is opened. The
        in-window candidates are still opened so a snapshot from another
        library in a shared backup folder cannot suppress this library's backup.
        """
        directory = self._target_directory(backup_dir, create=False)
        if not directory.is_dir():
            return True
        try:
            candidates_files = list(directory.iterdir())
        except OSError:
            return True
        now = self._clock.now_utc()
        interval = timedelta(minutes=settings.auto_interval_minutes)
        cutoff = now - interval
        live_id = self.library_id
        candidates: list[tuple[datetime, str, Path]] = []
        for path in candidates_files:
            parsed = self._parse_name(path.name)
            if parsed is None or parsed[1] not in AUTOMATIC_REASONS:
                continue
            created_at, _reason = parsed
            if created_at < cutoff or not path.is_file():
                continue
            candidates.append((created_at, path.name, path))
        for created_at, _name, path in sorted(candidates, reverse=True):
            meta = self._read_meta(path)
            if meta is None:
                continue
            _version, library_id = meta
            if live_id is not None and library_id != live_id:
                continue
            return created_at > now or now - created_at >= interval
        return True

    def ensure_automatic(
        self,
        settings: BackupSettings,
        *,
        backup_dir: Path | None = None,
    ) -> BackupEntry | None:
        """Create an automatic snapshot when the interval has elapsed."""
        with self._backup_lock:
            if not self.automatic_due(settings, backup_dir=backup_dir):
                return None
            entry = self.create("auto", backup_dir=backup_dir)
            self.prune_automatic(settings, backup_dir=backup_dir)
            return entry

    @staticmethod
    def select_retained(
        entries: list[BackupEntry],
        settings: BackupSettings,
    ) -> dict[str, set[str]]:
        """GFS selection: a snapshot can be kept by more than one tier."""
        ordered = sorted(
            (
                entry
                for entry in entries
                if entry.reason in AUTOMATIC_REASONS
            ),
            key=lambda entry: (entry.created_at, entry.name),
            reverse=True,
        )
        kept: dict[str, set[str]] = {}
        for entry in ordered[: settings.recent_count]:
            kept.setdefault(entry.name, set()).add("recent")

        def keep_periods(
            key: Callable[[datetime], object],
            count: int,
            label: str,
        ) -> None:
            if count <= 0:
                return
            seen = set()
            for entry in ordered:
                period = key(entry.created_at)
                if period in seen:
                    continue
                seen.add(period)
                if len(seen) > count:
                    break
                kept.setdefault(entry.name, set()).add(label)

        keep_periods(lambda moment: moment.date(), settings.daily_count, "daily")
        keep_periods(
            lambda moment: tuple(moment.isocalendar()[:2]),
            settings.weekly_count,
            "weekly",
        )
        keep_periods(
            lambda moment: (moment.year, moment.month),
            settings.monthly_count,
            "monthly",
        )
        return kept

    def prune_automatic(
        self,
        settings: BackupSettings,
        *,
        backup_dir: Path | None = None,
    ) -> list[Path]:
        with self._backup_lock:
            return self._prune_automatic(settings, backup_dir)

    def _prune_automatic(
        self,
        settings: BackupSettings,
        backup_dir: Path | None,
    ) -> list[Path]:
        directory = self._target_directory(backup_dir, create=False)
        if self.library_id is None:
            logger.warning(
                "Skipping backup pruning because the library identity is unknown."
            )
            return []
        automatic = [
            entry
            for entry in self.list_backups(backup_dir=backup_dir)
            if entry.reason in AUTOMATIC_REASONS
        ]
        kept = self.select_retained(automatic, settings)
        deleted: list[Path] = []
        for entry in automatic:
            if entry.name in kept:
                continue
            path = entry.path
            media = media_backup_path(path)
            manifest = media_manifest_path(path)
            try:
                media.unlink(missing_ok=True)
            except OSError:
                logger.warning(
                    "Could not prune media backup %s", media, exc_info=True
                )
            try:
                manifest.unlink(missing_ok=True)
            except OSError:
                logger.warning(
                    "Could not prune media manifest %s", manifest, exc_info=True
                )
            try:
                path.unlink()
                deleted.append(path)
            except OSError:
                logger.warning("Could not prune backup %s", path, exc_info=True)
                continue
        self._sweep_blob_store(directory)
        return deleted

    @staticmethod
    def tier_map(
        entries: list[BackupEntry],
        settings: BackupSettings,
    ) -> dict[str, tuple[str, ...]]:
        selected = BackupService.select_retained(entries, settings)
        return {
            name: tuple(tier for tier in TIERS if tier in tiers)
            for name, tiers in selected.items()
        }

    def disk_usage(
        self,
        *,
        backup_dir: Path | None = None,
        entries: list[BackupEntry] | None = None,
    ) -> int:
        directory = self._target_directory(backup_dir, create=False)
        listed = (
            entries
            if entries is not None
            else self.list_backups(backup_dir=backup_dir)
        )
        total = sum(
            entry.size_bytes + (entry.media_size_bytes or 0)
            for entry in listed
        )
        library_id = self.library_id
        if library_id is not None:
            blob_root = directory / "media-blobs" / library_id
            if blob_root.is_dir():
                for path in blob_root.rglob("*"):
                    if path.is_file() and not path.is_symlink():
                        try:
                            total += path.stat().st_size
                        except OSError:
                            continue
        return total

    @property
    def library_id(self) -> str | None:
        if self._live_id is _UNREAD:
            meta = self._read_meta(self.library_path)
            self._live_id = meta[1] if meta is not None else None
        return self._live_id if isinstance(self._live_id, str) else None

    # -- helpers -----------------------------------------------------------

    def _uses_blob_media(self) -> bool:
        if self.media_library_path is None or self.media_blob_root is None:
            return False
        meta = self._read_media_meta(self.media_library_path)
        return meta is not None and meta[0] >= MEDIA_BLOB_SCHEMA_VERSION

    @staticmethod
    def _media_format_for_media_db(path: Path) -> str:
        meta = BackupService._read_media_meta(path)
        if meta is None:
            return "none"
        return "legacy" if meta[0] == 1 else "current"

    def _media_entry_info(
        self,
        main_path: Path,
    ) -> tuple[str, int | None, int | None, int | None]:
        media = media_backup_path(main_path)
        if not media.is_file():
            return "none", None, None, None
        try:
            media_size = media.stat().st_size
        except OSError:
            media_size = None
        meta = self._read_media_meta(media)
        if meta is None:
            return "none", media_size, None, None
        if meta[0] == 1:
            return "legacy", media_size, None, None
        manifest = read_manifest(media_manifest_path(main_path))
        if manifest is None:
            return "current", media_size, None, None
        return (
            "current",
            media_size,
            len(manifest.blobs),
            manifest.total_bytes,
        )

    def _sweep_blob_store(self, directory: Path) -> None:
        library_id = self.library_id
        if library_id is None:
            return
        blob_root = directory / "media-blobs" / library_id
        if not blob_root.is_dir():
            return
        manifests: list[MediaManifest] = []
        for entry in self.list_backups(backup_dir=directory):
            if entry.media_format != "current":
                continue
            manifest = read_manifest(media_manifest_path(entry.path))
            if manifest is None:
                logger.warning(
                    "Keeping all backup images because %s has no manifest",
                    entry.name,
                )
                return
            manifests.append(manifest)
        removed = sweep_blobs(blob_root, manifests)
        if removed:
            logger.info("Removed %d unreferenced backup images", len(removed))

    @staticmethod
    def _index_rows(database: Path) -> list[MediaIndexRow]:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(
                f"{database.resolve().as_uri()}?mode=ro", uri=True, timeout=5
            )
            connection.row_factory = sqlite3.Row
            rows = connection.execute(
                "SELECT media_id, created_at, original_name, storage_name, "
                "sha256, byte_size, width, height, deleted_at FROM media_files "
                "WHERE storage_name IS NOT NULL ORDER BY created_at, media_id"
            ).fetchall()
        finally:
            if connection is not None:
                connection.close()
        result: list[MediaIndexRow] = []
        for row in rows:
            created_at = row["created_at"]
            if isinstance(created_at, str):
                try:
                    moment = datetime.fromisoformat(created_at)
                except ValueError:
                    moment = datetime.now(UTC)
            else:
                moment = datetime.now(UTC)
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=UTC)
            result.append(
                MediaIndexRow(
                    created_at=moment,
                    original_name=row["original_name"],
                    storage_name=row["storage_name"],
                    sha256=row["sha256"],
                    byte_size=row["byte_size"],
                    width=row["width"],
                    height=row["height"],
                    media_id=row["media_id"],
                    deleted_at=_parse_optional_moment(row["deleted_at"]),
                )
            )
        return result

    def _live_paths(self) -> set[str]:
        paths = [self.library_path]
        paths.extend(_sidecar(self.library_path, suffix) for suffix in ("wal", "shm"))
        if self.media_library_path is not None:
            paths.append(self.media_library_path)
            paths.extend(
                _sidecar(self.media_library_path, suffix)
                for suffix in ("wal", "shm")
            )
        if self.media_blob_root is not None:
            paths.append(self.media_blob_root)
        return {_normalized(path) for path in paths}

    def _is_live(self, path: Path) -> bool:
        return _normalized(path) in self._live_paths()

    def _target_directory(
        self,
        override: Path | None,
        *,
        create: bool,
    ) -> Path:
        directory = (
            self.backup_dir if override is None else Path(override)
        ).expanduser().resolve()
        if create:
            try:
                directory.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise InvalidBackupRequest(
                    f"the backup folder is not usable: {exc}"
                ) from exc
            if not directory.is_dir():
                raise InvalidBackupRequest(
                    "the backup folder is not a folder"
                )
        return directory

    def _next_path(
        self,
        directory: Path,
        reason: str,
        now: datetime,
    ) -> Path:
        stamp = now.astimezone(UTC).strftime("%Y%m%d-%H%M%S")
        base = f"library-{stamp}-{reason}"
        candidate = directory / f"{base}.sqlite"
        suffix = 1
        while (
            candidate.exists()
            or media_backup_path(candidate).exists()
            or media_manifest_path(candidate).exists()
        ):
            candidate = directory / f"{base}-{suffix}.sqlite"
            suffix += 1
        return candidate

    @staticmethod
    def _temporary_path(directory: Path, label: str) -> Path:
        try:
            handle, name = tempfile.mkstemp(
                dir=directory,
                prefix=f".{label}-",
                suffix=".tmp",
            )
        except OSError as exc:
            raise InvalidBackupRequest(
                f"the backup folder is not writable: {exc}"
            ) from exc
        os.close(handle)
        return Path(name)

    @staticmethod
    def _snapshot(source_path: Path, target_path: Path) -> None:
        source: sqlite3.Connection | None = None
        target: sqlite3.Connection | None = None
        try:
            source = sqlite3.connect(source_path, timeout=10)
            source.execute("PRAGMA busy_timeout=5000")
            target = sqlite3.connect(target_path)
            # Snapshots are standalone files; DELETE avoids WAL sidecars next
            # to every backup and keeps read-only inspection side-effect free.
            target.execute("PRAGMA journal_mode=DELETE")
            source.backup(target)
        finally:
            if target is not None:
                target.close()
            if source is not None:
                source.close()

    @staticmethod
    def _parse_name(name: str) -> tuple[datetime, str] | None:
        match = _NAME_RE.match(name)
        if match is None:
            return None
        date_part, time_part, reason = match.group(1), match.group(2), match.group(3)
        try:
            created_at = datetime.strptime(
                f"{date_part}{time_part}", "%Y%m%d%H%M%S"
            ).replace(tzinfo=UTC)
        except ValueError:
            return None
        return created_at, reason

    @staticmethod
    def _read_meta(path: Path) -> tuple[int, str | None] | None:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(
                f"{path.expanduser().resolve().as_uri()}?mode=ro",
                uri=True,
                timeout=5,
            )
            try:
                row = connection.execute(
                    "SELECT schema_version, library_id "
                    "FROM library_meta LIMIT 1"
                ).fetchone()
            except sqlite3.OperationalError:
                legacy = connection.execute(
                    "SELECT schema_version FROM library_meta LIMIT 1"
                ).fetchone()
                row = (legacy[0], None) if legacy is not None else None
        except (sqlite3.Error, OSError, ValueError):
            return None
        finally:
            if connection is not None:
                connection.close()
        if row is None:
            return None
        try:
            version = int(row[0])
        except (TypeError, ValueError):
            return None
        library_id = str(row[1]) if row[1] is not None else None
        return version, library_id

    @staticmethod
    def _read_media_meta(path: Path) -> tuple[int, str | None] | None:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(
                f"{path.expanduser().resolve().as_uri()}?mode=ro",
                uri=True,
                timeout=5,
            )
            row = connection.execute(
                "SELECT schema_version, library_id FROM media_meta LIMIT 1"
            ).fetchone()
        except (sqlite3.Error, OSError, ValueError):
            return None
        finally:
            if connection is not None:
                connection.close()
        if row is None:
            return None
        try:
            version = int(row[0])
        except (TypeError, ValueError):
            return None
        return version, None if row[1] is None else str(row[1])

    @staticmethod
    def _has_expected_tables(path: Path) -> bool:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(
                f"{path.as_uri()}?mode=ro&immutable=1", uri=True, timeout=5
            )
            rows = connection.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name IN ('library_meta', 'users')"
            ).fetchall()
        except (sqlite3.Error, OSError):
            return False
        finally:
            if connection is not None:
                connection.close()
        return {str(row[0]) for row in rows} == {"library_meta", "users"}

    @staticmethod
    def _media_integrity_problem(media: Path) -> str | None:
        connection: sqlite3.Connection | None = None
        try:
            connection = sqlite3.connect(
                f"{media.as_uri()}?mode=ro&immutable=1", uri=True, timeout=5
            )
            result = connection.execute("PRAGMA integrity_check").fetchone()
        except (sqlite3.Error, OSError):
            return "The media companion is not a valid media database."
        finally:
            if connection is not None:
                connection.close()
        if result is None or str(result[0]).lower() != "ok":
            return "The media companion failed its integrity check."
        return None

    @staticmethod
    def _read_schema(path: Path) -> int | None:
        meta = BackupService._read_meta(path)
        return meta[0] if meta is not None else None

    @staticmethod
    def _verify(path: Path) -> None:
        connection = sqlite3.connect(
            f"{path.as_uri()}?mode=ro&immutable=1", uri=True
        )
        try:
            result = connection.execute("PRAGMA integrity_check").fetchone()
        except sqlite3.Error as exc:
            raise BackupError(f"backup integrity check failed: {exc}") from exc
        finally:
            connection.close()
        if result is None or str(result[0]).lower() != "ok":
            raise BackupError(f"backup integrity check failed: {result}")

    @staticmethod
    def _invalid(
        path: Path,
        error: str,
        *,
        schema_version: int | None = None,
        size_bytes: int | None = None,
        media_size_bytes: int | None = None,
        is_folder: bool = False,
        library_id: str | None = None,
        media_format: str = "none",
    ) -> BackupInspection:
        return BackupInspection(
            path=path,
            valid=False,
            error=error,
            schema_version=schema_version,
            size_bytes=size_bytes,
            media_size_bytes=media_size_bytes,
            is_folder=is_folder,
            library_id=library_id,
            media_format=media_format,
        )


_UNREAD = object()
