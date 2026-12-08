"""Content-addressed media files with friendly, browsable storage names.

The SHA-256 is the dedupe and integrity key. The file name is a human-readable
label derived from the upload date and original name; SQLite stores the
authoritative ``storage_name``.
"""

from __future__ import annotations

import csv
import os
import re
import tempfile
import threading
import unicodedata
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from pathlib import Path, PurePosixPath

from fsrs_cards_api.modules.media.errors import MediaBlobMissing
from fsrs_cards_api.modules.media.models import MediaIndexRow

MEDIA_EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "video/mp4": ".mp4",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/mp4": ".m4a",
    "audio/aac": ".aac",
    "audio/ogg": ".ogg",
    "audio/flac": ".flac",
}
INDEX_NAME = "media-index.csv"
SWEEP_GRACE = timedelta(hours=24)

_ILLEGAL = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVED = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{n}" for n in range(1, 10)),
    *(f"LPT{n}" for n in range(1, 10)),
}
_STORAGE_RE = re.compile(r"^\d{4}/\d{2}/[^/\\]+$")


def extension_for(mime_type: str) -> str:
    return MEDIA_EXTENSIONS.get(mime_type, ".bin")


def sanitize_stem(original_name: str | None) -> str:
    name = (original_name or "media").replace("\\", "/").rsplit("/", 1)[-1]
    stem = PurePosixPath(name).stem or "media"
    stem = unicodedata.normalize("NFC", stem)
    stem = _ILLEGAL.sub("_", stem)
    stem = " ".join(stem.split()).strip(" .")
    stem = stem[:60].rstrip(" .")
    if not stem:
        stem = "media"
    if stem.upper() in _RESERVED:
        stem = f"_{stem}"
    return stem


def base_storage_name(
    created_at: datetime,
    original_name: str | None,
    mime_type: str,
) -> str:
    moment = created_at.astimezone(UTC)
    return (
        f"{moment:%Y/%m}/{moment:%Y%m%d}-"
        f"{sanitize_stem(original_name)}{extension_for(mime_type)}"
    )


def with_collision(storage_name: str, number: int) -> str:
    if number <= 1:
        return storage_name
    folder, _, filename = storage_name.rpartition("/")
    stem, dot, extension = filename.rpartition(".")
    if not dot:
        candidate = f"{filename}-{number}"
    else:
        candidate = f"{stem}-{number}.{extension}"
    return f"{folder}/{candidate}" if folder else candidate


def validate_storage_name(storage_name: str) -> str:
    """Reject absolute paths, traversal, backslashes, and unexpected shapes."""
    if not storage_name or "\\" in storage_name or "\x00" in storage_name:
        raise ValueError("invalid media storage name")
    path = PurePosixPath(storage_name)
    if path.is_absolute() or any(part in ("", ".", "..") for part in path.parts):
        raise ValueError("invalid media storage name")
    if not _STORAGE_RE.match(storage_name):
        raise ValueError("invalid media storage name")
    return storage_name


class MediaBlobStore:
    """Immutable image files under a friendly-named root."""

    def __init__(self, root: Path) -> None:
        self.root = root.expanduser().resolve()
        self.lock = threading.RLock()

    def path(self, storage_name: str) -> Path:
        validate_storage_name(storage_name)
        return self.root.joinpath(*storage_name.split("/"))

    def exists(self, storage_name: str) -> bool:
        return self.path(storage_name).is_file()

    def read(self, storage_name: str) -> bytes:
        path = self.path(storage_name)
        try:
            return path.read_bytes()
        except FileNotFoundError as exc:
            raise MediaBlobMissing(storage_name) from exc

    def write(self, storage_name: str, data: bytes) -> Path:
        """Write atomically; an existing identical file is reused."""
        target = self.path(storage_name)
        target.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(
            dir=target.parent,
            prefix=".tmp-",
            suffix=".part",
        )
        try:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise
        return target

    def unique_name(
        self,
        created_at: datetime,
        original_name: str | None,
        mime_type: str,
        *,
        taken: Iterable[str] = (),
    ) -> str:
        base = base_storage_name(created_at, original_name, mime_type)
        known = set(taken)
        number = 1
        candidate = base
        while candidate in known or self.exists(candidate):
            number += 1
            candidate = with_collision(base, number)
        return candidate

    def write_index(self, rows: Iterable[MediaIndexRow]) -> Path:
        target = self.root / INDEX_NAME
        self.root.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(
            dir=self.root,
            prefix=".tmp-index-",
            suffix=".part",
        )
        try:
            with os.fdopen(handle, "w", encoding="utf-8", newline="") as stream:
                writer = csv.writer(stream)
                writer.writerow(
                    [
                        "created_at",
                        "original_name",
                        "storage_name",
                        "sha256",
                        "byte_size",
                        "width",
                        "height",
                        "media_id",
                        "deleted_at",
                    ]
                )
                for row in rows:
                    writer.writerow(
                        [
                            row.created_at.astimezone(UTC).isoformat(),
                            row.original_name,
                            row.storage_name,
                            row.sha256,
                            row.byte_size,
                            row.width,
                            row.height,
                            str(row.media_id),
                            (
                                row.deleted_at.astimezone(UTC).isoformat()
                                if row.deleted_at is not None
                                else ""
                            ),
                        ]
                    )
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise
        return target

    def sweep(
        self,
        referenced: Iterable[str],
        *,
        grace: timedelta = SWEEP_GRACE,
    ) -> list[Path]:
        """Delete old unreferenced image files; never touch the index or temps."""
        known = set(referenced)
        cutoff = datetime.now(UTC) - grace
        removed: list[Path] = []
        if not self.root.is_dir():
            return removed
        for path in self.root.rglob("*"):
            if path.is_symlink() or not path.is_file():
                continue
            relative = path.relative_to(self.root).as_posix()
            if relative == INDEX_NAME or path.name.startswith("."):
                continue
            try:
                validate_storage_name(relative)
            except ValueError:
                continue
            if relative in known:
                continue
            modified = datetime.fromtimestamp(path.stat().st_mtime, UTC)
            if modified > cutoff:
                continue
            try:
                path.unlink()
                removed.append(path)
            except OSError:
                continue
        return removed
