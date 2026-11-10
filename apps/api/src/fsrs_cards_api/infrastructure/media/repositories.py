"""User-scoped media repository over the companion database."""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, select
from sqlalchemy.engine import RowMapping
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.media.models import MediaFile, MediaMetadata

from .models import media_files

_METADATA_COLUMNS = (
    media_files.c.media_id,
    media_files.c.user_id,
    media_files.c.sha256,
    media_files.c.mime_type,
    media_files.c.original_name,
    media_files.c.byte_size,
    media_files.c.width,
    media_files.c.height,
    media_files.c.created_at,
)


def _metadata(mapping: RowMapping) -> MediaMetadata:
    return MediaMetadata(
        media_id=mapping["media_id"],
        user_id=UserId(mapping["user_id"]),
        sha256=mapping["sha256"],
        mime_type=mapping["mime_type"],
        original_name=mapping["original_name"],
        byte_size=mapping["byte_size"],
        width=mapping["width"],
        height=mapping["height"],
        created_at=mapping["created_at"],
    )


class SqlMediaRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, record: MediaFile) -> None:
        self._session.execute(
            media_files.insert().values(
                media_id=record.media_id,
                user_id=record.user_id,
                sha256=record.sha256,
                mime_type=record.mime_type,
                original_name=record.original_name,
                byte_size=record.byte_size,
                width=record.width,
                height=record.height,
                content=record.content,
                created_at=record.created_at,
            )
        )

    def find_by_hash(self, user_id: UserId, sha256: str) -> MediaMetadata | None:
        row = self._session.execute(
            select(*_METADATA_COLUMNS)
            .where(
                media_files.c.user_id == user_id,
                media_files.c.sha256 == sha256,
            )
            .limit(1)
        ).first()
        return None if row is None else _metadata(row._mapping)

    def list_metadata(self, user_id: UserId) -> Sequence[MediaMetadata]:
        rows = self._session.execute(
            select(*_METADATA_COLUMNS)
            .where(media_files.c.user_id == user_id)
            .order_by(media_files.c.created_at.desc(), media_files.c.media_id)
        ).all()
        return [_metadata(row._mapping) for row in rows]

    def get_metadata(self, user_id: UserId, media_id: UUID) -> MediaMetadata | None:
        row = self._session.execute(
            select(*_METADATA_COLUMNS).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        ).first()
        return None if row is None else _metadata(row._mapping)

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile | None:
        row = self._session.execute(
            select(media_files).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        ).first()
        if row is None:
            return None
        metadata = _metadata(row._mapping)
        return MediaFile(
            media_id=metadata.media_id,
            user_id=metadata.user_id,
            sha256=metadata.sha256,
            mime_type=metadata.mime_type,
            original_name=metadata.original_name,
            byte_size=metadata.byte_size,
            width=metadata.width,
            height=metadata.height,
            created_at=metadata.created_at,
            content=row._mapping["content"],
        )

    def delete(self, user_id: UserId, media_id: UUID) -> None:
        self._session.execute(
            delete(media_files).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        )

    def delete_many(self, user_id: UserId, media_ids: Sequence[UUID]) -> None:
        ids = list(media_ids)
        if not ids:
            return
        self._session.execute(
            delete(media_files).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id.in_(ids),
            )
        )
