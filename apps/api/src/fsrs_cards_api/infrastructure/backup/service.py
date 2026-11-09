"""Online SQLite library snapshots and retention.

A library is a main SQLite file plus, when images exist, a companion media file.
Every snapshot writes both with the same stem so a restore can replace the pair.
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fsrs_core.kernel.clock import Clock

from fsrs_cards_api.modules.maintenance.errors import BackupError

logger = logging.getLogger(__name__)

REASONS = ("daily", "pre-migration", "manual", "pre-restore")
PUBLIC_REASONS = ("manual", "pre-restore")
DAILY_RETENTION = 10

_NAME_RE = re.compile(
    r"^library-(\d{8})-(\d{6})-(daily|pre-migration|manual|pre-restore)"
    r"(?:-\d+)?\.sqlite$"
)


@dataclass(frozen=True, slots=True)
class BackupEntry:
    name: str
    reason: str
    created_at: datetime
    size_bytes: int
    schema_version: int | None
    media_size_bytes: int | None = None


def media_backup_path(library_backup: Path) -> Path:
    """The paired media snapshot path for a main snapshot path."""
    return library_backup.with_name(
        library_backup.name[: -len(".sqlite")] + ".media.sqlite"
    )


class BackupService:
    def __init__(
        self,
        library_path: Path,
        clock: Clock,
        *,
        backup_dir: Path | None = None,
        media_library_path: Path | None = None,
        daily_retention: int = DAILY_RETENTION,
    ) -> None:
        self.library_path = library_path.expanduser().resolve()
        self.media_library_path = (
            media_library_path.expanduser().resolve()
            if media_library_path is not None
            else None
        )
        self.backup_dir = (
            backup_dir.expanduser().resolve()
            if backup_dir is not None
            else self.library_path.parent / "backups"
        )
        self._clock = clock
        self._daily_retention = max(1, daily_retention)

    def create(self, reason: str) -> BackupEntry:
        if reason not in REASONS:
            raise BackupError(f"unknown backup reason: {reason}")
        if not self.library_path.is_file():
            raise BackupError("the library file does not exist")

        self.backup_dir.mkdir(parents=True, exist_ok=True)
        now = self._clock.now_utc().replace(microsecond=0)
        final_path = self._next_path(reason, now)
        temp_path = final_path.with_name(final_path.name + ".tmp")
        media_final: Path | None = None
        media_temp: Path | None = None
        media_size: int | None = None
        try:
            self._snapshot(self.library_path, temp_path)
            self._verify(temp_path)
            if (
                self.media_library_path is not None
                and self.media_library_path.is_file()
            ):
                media_final = media_backup_path(final_path)
                media_temp = media_final.with_name(media_final.name + ".tmp")
                self._snapshot(self.media_library_path, media_temp)
                self._verify(media_temp)
                media_size = media_temp.stat().st_size
            os.replace(temp_path, final_path)
            if media_temp is not None and media_final is not None:
                try:
                    os.replace(media_temp, media_final)
                except OSError:
                    final_path.unlink(missing_ok=True)
                    raise
        except BackupError:
            raise
        except (sqlite3.Error, OSError) as exc:
            raise BackupError(f"could not create backup: {exc}") from exc
        finally:
            temp_path.unlink(missing_ok=True)
            if media_temp is not None:
                media_temp.unlink(missing_ok=True)

        return BackupEntry(
            name=final_path.name,
            reason=reason,
            created_at=now,
            size_bytes=final_path.stat().st_size,
            schema_version=self._read_schema(final_path),
            media_size_bytes=media_size,
        )

    def list_backups(self) -> list[BackupEntry]:
        if not self.backup_dir.is_dir():
            return []
        entries: list[BackupEntry] = []
        for path in self.backup_dir.iterdir():
            parsed = self._parse_name(path.name)
            if parsed is None or not path.is_file():
                continue
            created_at, reason = parsed
            try:
                size = path.stat().st_size
            except OSError:
                continue
            media = media_backup_path(path)
            try:
                media_size = media.stat().st_size if media.is_file() else None
            except OSError:
                media_size = None
            entries.append(
                BackupEntry(
                    name=path.name,
                    reason=reason,
                    created_at=created_at,
                    size_bytes=size,
                    schema_version=self._read_schema(path),
                    media_size_bytes=media_size,
                )
            )
        entries.sort(key=lambda entry: entry.created_at, reverse=True)
        return entries

    def ensure_daily(self) -> BackupEntry | None:
        now = self._clock.now_utc()
        newest = next(
            (entry for entry in self.list_backups() if entry.reason == "daily"),
            None,
        )
        if newest is not None and now - newest.created_at < timedelta(hours=24):
            return None
        entry = self.create("daily")
        self.prune_daily()
        return entry

    def prune_daily(self) -> list[Path]:
        daily = [entry for entry in self.list_backups() if entry.reason == "daily"]
        deleted: list[Path] = []
        for entry in daily[self._daily_retention :]:
            path = self.backup_dir / entry.name
            try:
                path.unlink()
                deleted.append(path)
            except OSError:
                logger.warning("Could not prune backup %s", path, exc_info=True)
                continue
            media = media_backup_path(path)
            try:
                media.unlink(missing_ok=True)
            except OSError:
                logger.warning(
                    "Could not prune media backup %s", media, exc_info=True
                )
        return deleted

    # -- helpers -----------------------------------------------------------

    def _next_path(self, reason: str, now: datetime) -> Path:
        stamp = now.astimezone(UTC).strftime("%Y%m%d-%H%M%S")
        base = f"library-{stamp}-{reason}"
        candidate = self.backup_dir / f"{base}.sqlite"
        suffix = 1
        while candidate.exists() or media_backup_path(candidate).exists():
            candidate = self.backup_dir / f"{base}-{suffix}.sqlite"
            suffix += 1
        return candidate

    @staticmethod
    def _snapshot(source_path: Path, target_path: Path) -> None:
        source: sqlite3.Connection | None = None
        target: sqlite3.Connection | None = None
        try:
            source = sqlite3.connect(source_path, timeout=10)
            source.execute("PRAGMA busy_timeout=5000")
            target = sqlite3.connect(target_path)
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
    def _verify(path: Path) -> None:
        connection = sqlite3.connect(path)
        try:
            result = connection.execute("PRAGMA integrity_check").fetchone()
        except sqlite3.Error as exc:
            raise BackupError(f"backup integrity check failed: {exc}") from exc
        finally:
            connection.close()
        if result is None or str(result[0]).lower() != "ok":
            raise BackupError(f"backup integrity check failed: {result}")

    @staticmethod
    def _read_schema(path: Path) -> int | None:
        try:
            connection = sqlite3.connect(path)
        except sqlite3.Error:
            return None
        try:
            row = connection.execute(
                "SELECT schema_version FROM library_meta"
            ).fetchone()
        except sqlite3.Error:
            return None
        finally:
            connection.close()
        return int(row[0]) if row else None
