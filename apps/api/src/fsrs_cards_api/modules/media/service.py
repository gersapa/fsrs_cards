"""Media application service."""

from __future__ import annotations

import hashlib
import logging
import unicodedata
from collections import Counter
from collections.abc import Mapping, Sequence
from contextlib import nullcontext
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore

from .errors import (
    InvalidMediaName,
    InvalidMediaTag,
    MediaInUse,
    MediaNotFound,
    MediaTooLarge,
)
from .models import (
    MediaBlobRef,
    MediaDeleteResult,
    MediaDetail,
    MediaFile,
    MediaIngestItem,
    MediaIngestResult,
    MediaKindFilter,
    MediaListItem,
    MediaListResult,
    MediaMetadata,
    MediaPurgeResult,
    MediaRestoreResult,
    MediaTagBulkResult,
    MediaTagCount,
)
from .ports import MediaUnitOfWork, MediaUnitOfWorkFactory, MediaUsagePort
from .probe import MAX_UPLOAD_BYTES, MediaInfo, probe_media, size_limit_for
from .query import MediaQuery, matching_media, select_media_page
from .tags import MAX_MEDIA_TAGS, canonical_tag, normalize_tags

logger = logging.getLogger(__name__)


def _clean_name(value: str | None) -> str:
    if not value:
        return "media"
    name = value.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(character for character in name if character.isprintable())
    name = name.strip()
    return name[:255] or "media"


def _rename_name(value: str) -> str:
    name = unicodedata.normalize("NFC", value).strip()
    if not name:
        raise InvalidMediaName("The media name cannot be empty.")
    if any(not character.isprintable() for character in name):
        raise InvalidMediaName("The media name cannot contain control characters.")
    if "/" in name or "\\" in name:
        raise InvalidMediaName("The media name cannot contain path separators.")
    if len(name) > 255:
        raise InvalidMediaName("The media name must be 255 characters or fewer.")
    return name


def _list_item(
    metadata: MediaMetadata,
    usage_count: int,
    tags: tuple[str, ...] = (),
) -> MediaListItem:
    return MediaListItem(
        media_id=metadata.media_id,
        user_id=metadata.user_id,
        sha256=metadata.sha256,
        mime_type=metadata.mime_type,
        original_name=metadata.original_name,
        description=metadata.description,
        byte_size=metadata.byte_size,
        width=metadata.width,
        height=metadata.height,
        duration_ms=metadata.duration_ms,
        created_at=metadata.created_at,
        deleted_at=metadata.deleted_at,
        usage_count=usage_count,
        tags=tags,
    )


class MediaService:
    def __init__(
        self,
        uow_factory: MediaUnitOfWorkFactory,
        clock: Clock,
        usage: MediaUsagePort,
        blob_store: MediaBlobStore | None = None,
    ) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._usage = usage
        self._blob_store = blob_store

    def _lock(self) -> Any:
        return (
            self._blob_store.lock
            if self._blob_store is not None
            else nullcontext()
        )

    def upload(
        self,
        user_id: UserId,
        data: bytes,
        original_name: str | None,
    ) -> MediaMetadata:
        if len(data) > MAX_UPLOAD_BYTES:
            raise MediaTooLarge(MAX_UPLOAD_BYTES)

        sha256 = hashlib.sha256(data).hexdigest()
        with self._lock():
            with self._uow() as uow:
                existing = uow.media.find_by_hash(user_id, sha256)
                if existing is not None:
                    if existing.deleted_at is not None:
                        uow.media.set_deleted(user_id, [existing.media_id], None)
                        uow.commit()
                    uow.media.ensure_blob(user_id, existing.media_id, data)
                    restored = (
                        uow.media.get_metadata(user_id, existing.media_id)
                        or existing
                    )
                    if existing.deleted_at is not None:
                        self._refresh_index(user_id)
                    return restored

            info = probe_media(data)
            limit = size_limit_for(info.mime_type)
            if len(data) > limit:
                raise MediaTooLarge(limit)
            record = MediaFile(
                media_id=uuid4(),
                user_id=user_id,
                sha256=sha256,
                mime_type=info.mime_type,
                original_name=_clean_name(original_name),
                byte_size=len(data),
                width=info.width,
                height=info.height,
                duration_ms=info.duration_ms,
                created_at=self._clock.now_utc(),
                content=data,
            )
            try:
                with self._uow() as uow:
                    uow.media.add(record)
                    uow.commit()
            except IntegrityError:
                # Another upload of the same bytes won the unique constraint.
                with self._uow() as uow:
                    existing = uow.media.find_by_hash(user_id, sha256)
                    if existing is None:
                        raise
                    if existing.deleted_at is not None:
                        uow.media.set_deleted(user_id, [existing.media_id], None)
                        uow.commit()
                    uow.media.ensure_blob(user_id, existing.media_id, data)
                    restored = (
                        uow.media.get_metadata(user_id, existing.media_id)
                        or existing
                    )
                    if existing.deleted_at is not None:
                        self._refresh_index(user_id)
                    return restored
            self._refresh_index(user_id)
            return record

    def import_many(
        self,
        user_id: UserId,
        items: Sequence[MediaIngestItem],
    ) -> Mapping[str, MediaIngestResult]:
        """Ingest a batch of images with one commit and one index refresh.

        Results are keyed by SHA-256. Repeated bytes inside the batch and rows
        already in the library (including Recycle Bin rows) are reused, so a
        container import never creates a second blob for the same image.
        """
        unique: dict[str, MediaIngestItem] = {}
        for item in items:
            if len(item.data) > MAX_UPLOAD_BYTES:
                raise MediaTooLarge(MAX_UPLOAD_BYTES)
            sha256 = hashlib.sha256(item.data).hexdigest()
            if sha256 not in unique:
                unique[sha256] = item
        if not unique:
            return {}

        parsed: dict[str, MediaInfo] = {}
        for sha, item in unique.items():
            info = probe_media(item.data)
            limit = size_limit_for(info.mime_type)
            if len(item.data) > limit:
                raise MediaTooLarge(limit)
            parsed[sha] = info
        now = self._clock.now_utc()
        results: dict[str, MediaIngestResult] = {}

        with self._lock():
            for attempt in range(2):
                try:
                    with self._uow() as uow:
                        results = self._ingest_batch(
                            uow,
                            user_id,
                            unique,
                            parsed,
                            now,
                        )
                        uow.commit()
                    break
                except IntegrityError:
                    # Another writer inserted one of these hashes between our
                    # lookup and commit. Re-read the winners and retry once.
                    if attempt == 1:
                        raise
            if any(
                result.created or result.restored
                for result in results.values()
            ):
                self._refresh_index(user_id)
        return results

    def _ingest_batch(
        self,
        uow: MediaUnitOfWork,
        user_id: UserId,
        unique: Mapping[str, MediaIngestItem],
        parsed: Mapping[str, MediaInfo],
        now: datetime,
    ) -> dict[str, MediaIngestResult]:
        existing = {
            sha: uow.media.find_by_hash(user_id, sha) for sha in unique
        }
        restore: list[UUID] = []
        new_records: list[MediaFile] = []
        results: dict[str, MediaIngestResult] = {}
        used_preferred: set[UUID] = set()
        for sha, item in unique.items():
            found = existing[sha]
            if found is not None:
                if found.deleted_at is not None:
                    restore.append(found.media_id)
                uow.media.ensure_blob(user_id, found.media_id, item.data)
                results[sha] = MediaIngestResult(
                    media_id=found.media_id,
                    sha256=sha,
                    created=False,
                    restored=found.deleted_at is not None,
                    requested_media_id=item.media_id,
                )
                continue
            info = parsed[sha]
            preferred = item.media_id
            if preferred is not None and (
                preferred in used_preferred
                or uow.media.get_metadata(
                    user_id, preferred, include_deleted=True
                )
                is not None
            ):
                preferred = None
            if preferred is not None:
                used_preferred.add(preferred)
            record = MediaFile(
                media_id=preferred or uuid4(),
                user_id=user_id,
                sha256=sha,
                mime_type=info.mime_type,
                original_name=_clean_name(item.original_name),
                description=item.description,
                byte_size=len(item.data),
                width=info.width,
                height=info.height,
                duration_ms=info.duration_ms,
                created_at=item.created_at or now,
                content=item.data,
            )
            new_records.append(record)
            results[sha] = MediaIngestResult(
                media_id=record.media_id,
                sha256=sha,
                created=True,
                restored=False,
                requested_media_id=item.media_id,
            )
        if restore:
            uow.media.set_deleted(user_id, restore, None)
        if new_records:
            uow.media.add_many(new_records)
        return results

    def _refresh_index(self, user_id: UserId) -> None:
        if self._blob_store is None:
            return
        try:
            with self._uow() as uow:
                rows = uow.media.index_rows(user_id)
            self._blob_store.write_index(rows)
        except Exception:
            logger.warning("Could not refresh the media index", exc_info=True)

    def _release_blobs(self, refs: Sequence[MediaBlobRef]) -> None:
        if self._blob_store is None or not refs:
            return
        with self._uow() as uow:
            uow.media.release_blobs(refs)
            uow.commit()

    def list_media(
        self,
        user_id: UserId,
        query: MediaQuery | None = None,
    ) -> MediaListResult:
        effective = query or MediaQuery()
        with self._uow() as uow:
            rows = uow.media.list_metadata(user_id, deleted=effective.deleted)
            tags = uow.media.list_tags(user_id, deleted=effective.deleted)
            recycled_count = uow.media.count_deleted(user_id)
        counts = self._usage.counts(user_id)
        self._refresh_index(user_id)
        return select_media_page(
            rows,
            counts,
            effective,
            tags,
            recycled_count=recycled_count,
        )

    def get_detail(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        used_by_limit: int = 100,
        include_deleted: bool = False,
    ) -> MediaDetail:
        with self._uow() as uow:
            metadata = uow.media.get_metadata(
                user_id,
                media_id,
                include_deleted=include_deleted,
            )
            tags = uow.media.get_tags(
                user_id,
                media_id,
                include_deleted=include_deleted,
            )
        if metadata is None:
            raise MediaNotFound(media_id)
        references = self._usage.references(
            user_id,
            media_id,
            limit=max(0, used_by_limit),
        )
        return MediaDetail(
            item=_list_item(metadata, references.total, tags),
            used_by=references.items,
            used_by_truncated=references.total > len(references.items),
        )

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile:
        with self._uow() as uow:
            record = uow.media.get_content(user_id, media_id)
        if record is None:
            raise MediaNotFound(media_id)
        return record

    def list_archive_media(
        self,
        user_id: UserId,
    ) -> tuple[tuple[MediaMetadata, tuple[str, ...]], ...]:
        """Return every media row and its tags, including the Recycle Bin."""
        with self._uow() as uow:
            rows = list(uow.media.list_metadata(user_id, deleted=False))
            rows.extend(uow.media.list_metadata(user_id, deleted=True))
            tags = dict(uow.media.list_tags(user_id, deleted=False))
            tags.update(uow.media.list_tags(user_id, deleted=True))
        return tuple(
            (row, tags.get(row.media_id, ())) for row in rows
        )

    def import_archive_media(
        self,
        user_id: UserId,
        items: Sequence[MediaIngestItem],
        *,
        preserve_ids: bool,
        metadata_scope: str = "all",
    ) -> tuple[dict[UUID, UUID], dict[str, int]]:
        """Ingest archive media and return the requested→actual id mapping.

        Restore preserves archived UUIDs when they are free so `media:<uuid>`
        references and note content hashes stay valid. Merge lets the store
        dedupe by SHA-256 and reports every UUID it had to change.
        """
        if metadata_scope not in ("all", "created", "none"):
            raise ValueError("metadata_scope must be all, created, or none")
        prepared = [
            MediaIngestItem(
                data=item.data,
                original_name=item.original_name,
                media_id=item.media_id if preserve_ids else None,
                description=item.description,
                tags=item.tags,
                created_at=item.created_at,
            )
            for item in items
        ]
        requested = {
            hashlib.sha256(item.data).hexdigest(): item.media_id
            for item in items
            if item.media_id is not None
        }
        results = self.import_many(user_id, prepared)
        remap: dict[UUID, UUID] = {}
        counts = {"created": 0, "reused": 0, "restored": 0, "remapped": 0}
        by_sha = {
            hashlib.sha256(item.data).hexdigest(): item for item in prepared
        }
        pending: dict[UUID, MediaIngestItem] = {}
        for sha, result in results.items():
            if result.created:
                counts["created"] += 1
            elif result.restored:
                counts["restored"] += 1
            else:
                counts["reused"] += 1
            archived_id = requested.get(sha)
            if archived_id is not None:
                remap[archived_id] = result.media_id
                if result.media_id != archived_id:
                    counts["remapped"] += 1
            item = by_sha.get(sha)
            if item is not None and (
                metadata_scope == "all"
                or (metadata_scope == "created" and result.created)
            ):
                pending[result.media_id] = item
        if pending:
            now = self._clock.now_utc()
            with self._uow() as uow:
                for media_id, item in pending.items():
                    if item.description is not None:
                        uow.media.set_description(
                            user_id, media_id, item.description
                        )
                    if item.tags:
                        uow.media.set_tags(
                            user_id,
                            media_id,
                            normalize_tags(item.tags),
                            now,
                        )
                uow.commit()
        return remap, counts

    def update_media(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        original_name: str | None = None,
        tags: Sequence[str] | None = None,
        description: str | None = None,
        description_set: bool = False,
    ) -> MediaDetail:
        name = _rename_name(original_name) if original_name is not None else None
        normalized = normalize_tags(tags) if tags is not None else None
        renamed = False
        described = False
        lock = self._lock() if name is not None else nullcontext()
        with lock:
            with self._uow() as uow:
                existing = uow.media.get_metadata(user_id, media_id)
                if existing is None:
                    raise MediaNotFound(media_id)
                if name is not None and name != existing.original_name:
                    if not uow.media.rename(user_id, media_id, name):
                        raise MediaNotFound(media_id)
                    renamed = True
                if description_set and description != existing.description:
                    if not uow.media.set_description(user_id, media_id, description):
                        raise MediaNotFound(media_id)
                    described = True
                if normalized is not None:
                    uow.media.set_tags(
                        user_id,
                        media_id,
                        normalized,
                        self._clock.now_utc(),
                    )
                uow.commit()
            if renamed or described:
                self._refresh_index(user_id)
        return self.get_detail(user_id, media_id)

    def bulk_tags(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
        *,
        add: Sequence[str] = (),
        remove: Sequence[str] = (),
    ) -> MediaTagBulkResult:
        add_tags = set(normalize_tags(add))
        remove_tags = set(normalize_tags(remove))
        if add_tags & remove_tags:
            raise InvalidMediaTag("A tag cannot be both added and removed.")
        requested = list(dict.fromkeys(media_ids))
        updated: list[UUID] = []
        missing: list[UUID] = []
        now = self._clock.now_utc()
        with self._uow() as uow:
            existing = {
                row.media_id for row in uow.media.list_metadata(user_id)
            }
            current = uow.media.list_tags(user_id)
            for media_id in requested:
                if media_id not in existing:
                    missing.append(media_id)
                    continue
                next_tags = (set(current.get(media_id, ())) - remove_tags) | add_tags
                if len(next_tags) > MAX_MEDIA_TAGS:
                    raise InvalidMediaTag(
                        f"A media item can have at most {MAX_MEDIA_TAGS} tags."
                    )
                ordered = tuple(sorted(next_tags))
                if ordered != current.get(media_id, ()):
                    uow.media.set_tags(user_id, media_id, ordered, now)
                updated.append(media_id)
            uow.commit()
        return MediaTagBulkResult(
            updated=tuple(updated),
            missing=tuple(missing),
        )

    def list_tags(self, user_id: UserId) -> tuple[MediaTagCount, ...]:
        with self._uow() as uow:
            mapping = uow.media.list_tags(user_id)
        counter: Counter[str] = Counter()
        for tags in mapping.values():
            counter.update(tags)
        return tuple(
            MediaTagCount(tag=tag, count=count)
            for tag, count in sorted(counter.items())
        )

    def rename_tag(self, user_id: UserId, old: str, new: str) -> int:
        old_tag = canonical_tag(old)
        new_tag = canonical_tag(new)
        if old_tag == new_tag:
            return 0
        with self._uow() as uow:
            affected = uow.media.rename_tag(
                user_id,
                old_tag,
                new_tag,
                self._clock.now_utc(),
            )
            uow.commit()
        return affected

    def delete_tag(self, user_id: UserId, tag: str) -> int:
        canonical = canonical_tag(tag)
        with self._uow() as uow:
            affected = uow.media.delete_tag(user_id, canonical)
            uow.commit()
        return affected

    def delete_media(self, user_id: UserId, media_id: UUID) -> None:
        with self._lock():
            with self._uow() as uow:
                if uow.media.get_metadata(user_id, media_id) is None:
                    raise MediaNotFound(media_id)
                usage_count = self._usage.count(user_id, media_id)
                if usage_count > 0:
                    raise MediaInUse(usage_count)
                uow.media.set_deleted(user_id, [media_id], self._clock.now_utc())
                uow.commit()
            self._refresh_index(user_id)

    def bulk_delete(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
    ) -> MediaDeleteResult:
        requested = list(dict.fromkeys(media_ids))
        with self._lock():
            with self._uow() as uow:
                rows = {
                    row.media_id: row
                    for row in uow.media.list_metadata(user_id)
                }
                counts = self._usage.protected_counts(user_id)
                missing = [
                    media_id for media_id in requested if media_id not in rows
                ]
                found = [
                    media_id for media_id in requested if media_id in rows
                ]
                in_use = [
                    media_id for media_id in found if counts.get(media_id, 0) > 0
                ]
                deleted = [
                    media_id
                    for media_id in found
                    if counts.get(media_id, 0) == 0
                ]
                if deleted:
                    uow.media.set_deleted(
                        user_id,
                        deleted,
                        self._clock.now_utc(),
                    )
                    uow.commit()
            self._refresh_index(user_id)
        return MediaDeleteResult(
            deleted=tuple(deleted),
            in_use=tuple(in_use),
            missing=tuple(missing),
        )

    def delete_unused(
        self,
        user_id: UserId,
        *,
        kind: MediaKindFilter = "all",
        query: str = "",
        tags: Sequence[str] = (),
    ) -> MediaDeleteResult:
        selected_tags = normalize_tags(tags)
        with self._lock():
            with self._uow() as uow:
                rows = uow.media.list_metadata(user_id)
                tag_map = uow.media.list_tags(user_id)
                counts = self._usage.protected_counts(user_id)
                matching = matching_media(
                    rows,
                    counts,
                    kind=kind,
                    q=query,
                    tags=selected_tags,
                    tag_map=tag_map,
                )
                unused = [
                    item.media_id for item in matching if item.usage_count == 0
                ]
                in_use = [
                    item.media_id for item in matching if item.usage_count > 0
                ]
                if unused:
                    uow.media.set_deleted(
                        user_id,
                        unused,
                        self._clock.now_utc(),
                    )
                    uow.commit()
            self._refresh_index(user_id)
        return MediaDeleteResult(
            deleted=tuple(unused),
            in_use=tuple(in_use),
            missing=(),
        )

    def restore_media(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
    ) -> MediaRestoreResult:
        requested = list(dict.fromkeys(media_ids))
        with self._lock():
            with self._uow() as uow:
                deleted_rows = {
                    row.media_id: row
                    for row in uow.media.list_metadata(user_id, deleted=True)
                }
                restored = [
                    media_id
                    for media_id in requested
                    if media_id in deleted_rows
                ]
                missing = [
                    media_id
                    for media_id in requested
                    if media_id not in deleted_rows
                ]
                if restored:
                    uow.media.set_deleted(user_id, restored, None)
                    uow.commit()
            if restored:
                self._refresh_index(user_id)
        return MediaRestoreResult(
            restored=tuple(restored),
            missing=tuple(missing),
        )

    def purge_media(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
    ) -> MediaPurgeResult:
        requested = list(dict.fromkeys(media_ids))
        with self._lock():
            with self._uow() as uow:
                deleted_rows = {
                    row.media_id: row
                    for row in uow.media.list_metadata(user_id, deleted=True)
                }
                counts = self._usage.protected_counts(user_id)
                missing = [
                    media_id
                    for media_id in requested
                    if media_id not in deleted_rows
                ]
                found = [
                    media_id
                    for media_id in requested
                    if media_id in deleted_rows
                ]
                in_use = [
                    media_id for media_id in found if counts.get(media_id, 0) > 0
                ]
                purged = [
                    media_id
                    for media_id in found
                    if counts.get(media_id, 0) == 0
                ]
                refs: list[MediaBlobRef] = []
                if purged:
                    refs = uow.media.purge_many(user_id, purged)
                    uow.commit()
            self._release_blobs(refs)
            if purged:
                self._refresh_index(user_id)
        return MediaPurgeResult(
            purged=tuple(purged),
            in_use=tuple(in_use),
            missing=tuple(missing),
        )

    def empty_recycle(self, user_id: UserId) -> MediaPurgeResult:
        with self._lock():
            with self._uow() as uow:
                deleted_rows = {
                    row.media_id: row
                    for row in uow.media.list_metadata(user_id, deleted=True)
                }
                counts = self._usage.protected_counts(user_id)
                in_use = [
                    media_id
                    for media_id in deleted_rows
                    if counts.get(media_id, 0) > 0
                ]
                purged = [
                    media_id
                    for media_id in deleted_rows
                    if counts.get(media_id, 0) == 0
                ]
                refs: list[MediaBlobRef] = []
                if purged:
                    refs = uow.media.purge_many(user_id, purged)
                    uow.commit()
            self._release_blobs(refs)
            if purged:
                self._refresh_index(user_id)
        return MediaPurgeResult(
            purged=tuple(purged),
            in_use=tuple(in_use),
            missing=(),
        )
