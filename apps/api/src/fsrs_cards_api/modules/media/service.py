"""Image media application service."""

from __future__ import annotations

import hashlib
import logging
import unicodedata
from collections import Counter
from collections.abc import Sequence
from contextlib import nullcontext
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
from .imageinfo import MAX_MEDIA_BYTES, parse_image
from .models import (
    MediaBlobRef,
    MediaDeleteResult,
    MediaDetail,
    MediaFile,
    MediaKindFilter,
    MediaListItem,
    MediaListResult,
    MediaMetadata,
    MediaTagBulkResult,
    MediaTagCount,
)
from .ports import MediaUnitOfWorkFactory, MediaUsagePort
from .query import MediaQuery, matching_media, select_media_page
from .tags import MAX_MEDIA_TAGS, canonical_tag, normalize_tags

logger = logging.getLogger(__name__)


def _clean_name(value: str | None) -> str:
    if not value:
        return "image"
    name = value.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(character for character in name if character.isprintable())
    name = name.strip()
    return name[:255] or "image"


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
        byte_size=metadata.byte_size,
        width=metadata.width,
        height=metadata.height,
        created_at=metadata.created_at,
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
        if len(data) > MAX_MEDIA_BYTES:
            raise MediaTooLarge(MAX_MEDIA_BYTES)

        sha256 = hashlib.sha256(data).hexdigest()
        with self._lock():
            with self._uow() as uow:
                existing = uow.media.find_by_hash(user_id, sha256)
                if existing is not None:
                    uow.media.ensure_blob(user_id, existing.media_id, data)
                    return existing

            info = parse_image(data)
            record = MediaFile(
                media_id=uuid4(),
                user_id=user_id,
                sha256=sha256,
                mime_type=info.mime_type,
                original_name=_clean_name(original_name),
                byte_size=len(data),
                width=info.width,
                height=info.height,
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
                    uow.media.ensure_blob(user_id, existing.media_id, data)
                    return existing
            self._refresh_index(user_id)
            return record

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
        with self._uow() as uow:
            rows = uow.media.list_metadata(user_id)
            tags = uow.media.list_tags(user_id)
        counts = self._usage.counts(user_id)
        self._refresh_index(user_id)
        return select_media_page(rows, counts, query or MediaQuery(), tags)

    def get_detail(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        used_by_limit: int = 100,
    ) -> MediaDetail:
        with self._uow() as uow:
            metadata = uow.media.get_metadata(user_id, media_id)
            tags = uow.media.get_tags(user_id, media_id)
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

    def update_media(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        original_name: str | None = None,
        tags: Sequence[str] | None = None,
    ) -> MediaDetail:
        name = _rename_name(original_name) if original_name is not None else None
        normalized = normalize_tags(tags) if tags is not None else None
        renamed = False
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
                if normalized is not None:
                    uow.media.set_tags(
                        user_id,
                        media_id,
                        normalized,
                        self._clock.now_utc(),
                    )
                uow.commit()
            if renamed:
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
                refs = uow.media.delete(user_id, media_id)
                uow.commit()
            self._release_blobs(refs)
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
                counts = self._usage.counts(user_id)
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
                refs: list[MediaBlobRef] = []
                if deleted:
                    refs = uow.media.delete_many(user_id, deleted)
                    uow.commit()
            self._release_blobs(refs)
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
                counts = self._usage.counts(user_id)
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
                refs: list[MediaBlobRef] = []
                if unused:
                    refs = uow.media.delete_many(user_id, unused)
                    uow.commit()
            self._release_blobs(refs)
            self._refresh_index(user_id)
        return MediaDeleteResult(
            deleted=tuple(unused),
            in_use=tuple(in_use),
            missing=(),
        )
