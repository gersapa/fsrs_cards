"""Image media application service."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Sequence
from contextlib import nullcontext
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore

from .errors import MediaInUse, MediaNotFound, MediaTooLarge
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
)
from .ports import MediaUnitOfWorkFactory, MediaUsagePort
from .query import MediaQuery, matching_media, select_media_page

logger = logging.getLogger(__name__)


def _clean_name(value: str | None) -> str:
    if not value:
        return "image"
    name = value.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(character for character in name if character.isprintable())
    name = name.strip()
    return name[:255] or "image"


def _list_item(metadata: MediaMetadata, usage_count: int) -> MediaListItem:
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
        counts = self._usage.counts(user_id)
        self._refresh_index(user_id)
        return select_media_page(rows, counts, query or MediaQuery())

    def get_detail(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        used_by_limit: int = 100,
    ) -> MediaDetail:
        with self._uow() as uow:
            metadata = uow.media.get_metadata(user_id, media_id)
        if metadata is None:
            raise MediaNotFound(media_id)
        references = self._usage.references(
            user_id,
            media_id,
            limit=max(0, used_by_limit),
        )
        return MediaDetail(
            item=_list_item(metadata, references.total),
            used_by=references.items,
            used_by_truncated=references.total > len(references.items),
        )

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile:
        with self._uow() as uow:
            record = uow.media.get_content(user_id, media_id)
        if record is None:
            raise MediaNotFound(media_id)
        return record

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
    ) -> MediaDeleteResult:
        with self._lock():
            with self._uow() as uow:
                rows = uow.media.list_metadata(user_id)
                counts = self._usage.counts(user_id)
                matching = matching_media(rows, counts, kind=kind, q=query)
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
