"""Image media application service."""

from __future__ import annotations

import hashlib
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.exc import IntegrityError

from .errors import MediaInUse, MediaNotFound, MediaTooLarge
from .imageinfo import MAX_MEDIA_BYTES, parse_image
from .models import MediaFile, MediaListItem, MediaListResult, MediaMetadata
from .ports import MediaUnitOfWorkFactory, MediaUsagePort


def _clean_name(value: str | None) -> str:
    if not value:
        return "image"
    name = value.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(character for character in name if character.isprintable())
    name = name.strip()
    return name[:255] or "image"


class MediaService:
    def __init__(
        self,
        uow_factory: MediaUnitOfWorkFactory,
        clock: Clock,
        usage: MediaUsagePort,
    ) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._usage = usage

    def upload(
        self,
        user_id: UserId,
        data: bytes,
        original_name: str | None,
    ) -> MediaMetadata:
        if len(data) > MAX_MEDIA_BYTES:
            raise MediaTooLarge(MAX_MEDIA_BYTES)

        sha256 = hashlib.sha256(data).hexdigest()
        with self._uow() as uow:
            existing = uow.media.find_by_hash(user_id, sha256)
            if existing is not None:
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
                return existing
        return record

    def list_media(self, user_id: UserId) -> MediaListResult:
        with self._uow() as uow:
            rows = uow.media.list_metadata(user_id)
        counts = self._usage.counts(user_id)
        items = tuple(
            MediaListItem(
                media_id=row.media_id,
                user_id=row.user_id,
                sha256=row.sha256,
                mime_type=row.mime_type,
                original_name=row.original_name,
                byte_size=row.byte_size,
                width=row.width,
                height=row.height,
                created_at=row.created_at,
                usage_count=counts.get(row.media_id, 0),
            )
            for row in rows
        )
        return MediaListResult(
            items=items,
            total_bytes=sum(row.byte_size for row in rows),
        )

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile:
        with self._uow() as uow:
            record = uow.media.get_content(user_id, media_id)
        if record is None:
            raise MediaNotFound(media_id)
        return record

    def delete_media(self, user_id: UserId, media_id: UUID) -> None:
        with self._uow() as uow:
            if uow.media.get_metadata(user_id, media_id) is None:
                raise MediaNotFound(media_id)
            usage_count = self._usage.count(user_id, media_id)
            if usage_count > 0:
                raise MediaInUse(usage_count)
            uow.media.delete(user_id, media_id)
            uow.commit()
