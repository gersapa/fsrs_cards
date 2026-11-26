"""Media export/ingest for the `.fsz` archive."""

from __future__ import annotations

import hashlib
import zipfile
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.media.errors import (
    InvalidMedia,
    UnsupportedMediaType,
)
from fsrs_cards_api.modules.media.models import MediaIngestItem
from fsrs_cards_api.modules.media.probe import (
    MAX_UPLOAD_BYTES,
    probe_media,
    size_limit_for,
)
from fsrs_cards_api.modules.media.service import MediaService

from . import archive as fmt
from .errors import ArchiveCancelled, ArchiveMediaError
from .progress import ProgressReporter

MEDIA_BATCH_BYTES = 64 * 1024 * 1024
MEDIA_BATCH_COUNT = 100


@dataclass(slots=True)
class MediaIngestMap:
    remap: dict[UUID, UUID]
    counts: dict[str, int]
    invalid: list[tuple[str, str]]
    missing: list[UUID]


def ingest_archive_media(
    archive: zipfile.ZipFile,
    media: tuple[fmt.MediaEntry, ...],
    *,
    media_service: MediaService,
    user_id: UserId,
    preserve_ids: bool,
    strict: bool,
    reporter: ProgressReporter | None = None,
    root_prefix: str = "",
) -> MediaIngestMap:
    """Read archived media, verify it, and ingest it into the companion store."""
    available = [entry for entry in media if entry.path]
    missing = [entry.media_id for entry in media if not entry.path]
    invalid: list[tuple[str, str]] = []
    remap: dict[UUID, UUID] = {}
    counts = {"created": 0, "reused": 0, "restored": 0, "remapped": 0}

    if reporter is not None:
        reporter.phase("media", total=len(available), processed=0)
    if not available:
        return MediaIngestMap(remap=remap, counts=counts, invalid=invalid, missing=missing)

    batch: list[MediaIngestItem] = []
    batch_bytes = 0
    processed = 0

    def flush() -> None:
        nonlocal batch, batch_bytes
        if not batch:
            return
        try:
            mapped, batch_counts = media_service.import_archive_media(
                user_id,
                batch,
                preserve_ids=preserve_ids,
                metadata_scope="created",
            )
        except (ArchiveMediaError, InvalidMedia, UnsupportedMediaType) as exc:
            if strict:
                raise ArchiveMediaError(str(exc)) from exc
            invalid.extend((item.original_name or "media", str(exc)) for item in batch)
        else:
            remap.update(mapped)
            for key, value in batch_counts.items():
                counts[key] = counts.get(key, 0) + value
        batch = []
        batch_bytes = 0

    for entry in available:
        if reporter is not None and reporter.cancelled:
            raise ArchiveCancelled()
        processed += 1
        try:
            info = archive.getinfo(f"{root_prefix}{entry.path}")
        except KeyError:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} is listed but missing."
                ) from None
            invalid.append((entry.path or "media", "missing from the archive"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        if info.file_size != entry.byte_size:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} has a different size than declared."
                )
            invalid.append((entry.path or "media", "size does not match the manifest"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        if info.file_size > MAX_UPLOAD_BYTES:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} exceeds its size limit."
                )
            invalid.append((entry.path or "media", "exceeds the media size limit"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        try:
            data = archive.read(info)
        except zipfile.BadZipFile as exc:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} is corrupt."
                ) from exc
            invalid.append((entry.path or "media", "corrupt archive entry"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        if hashlib.sha256(data).hexdigest() != entry.sha256:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} failed its SHA-256 check."
                )
            invalid.append((entry.path or "media", "SHA-256 does not match the manifest"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        try:
            probed = probe_media(data)
        except (InvalidMedia, UnsupportedMediaType) as exc:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} is not supported: {exc}"
                ) from exc
            invalid.append((entry.path or "media", "not a supported media file"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        limit = size_limit_for(probed.mime_type)
        if len(data) > limit:
            if strict:
                raise ArchiveMediaError(
                    f"Media entry {entry.path!r} exceeds its size limit."
                )
            invalid.append((entry.path or "media", "exceeds the media size limit"))
            _advance(reporter, processed, entry.original_name, len(available))
            continue
        batch.append(
            MediaIngestItem(
                data=data,
                media_id=entry.media_id,
                original_name=entry.original_name,
                description=entry.description,
                tags=entry.tags,
                created_at=entry.created_at,
            )
        )
        batch_bytes += len(data)
        if len(batch) >= MEDIA_BATCH_COUNT or batch_bytes >= MEDIA_BATCH_BYTES:
            flush()
        _advance(reporter, processed, entry.original_name, len(available))
    flush()
    return MediaIngestMap(remap=remap, counts=counts, invalid=invalid, missing=missing)


def _advance(
    reporter: ProgressReporter | None,
    processed: int,
    current: str | None,
    total: int,
) -> None:
    if reporter is not None:
        reporter.advance(processed, current=current)
        if processed >= total:
            reporter.phase("media", total=total, processed=processed)
