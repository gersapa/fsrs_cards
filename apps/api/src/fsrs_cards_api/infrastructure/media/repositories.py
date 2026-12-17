"""User-scoped media repository over the companion database."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import and_, delete, func, insert, literal, select
from sqlalchemy.engine import CursorResult, RowMapping
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore
from fsrs_cards_api.modules.media.errors import MediaBlobMissing
from fsrs_cards_api.modules.media.models import (
    MediaBlobRef,
    MediaFile,
    MediaIndexRow,
    MediaMetadata,
)

from .models import media_files, media_tags

_METADATA_COLUMNS = (
    media_files.c.media_id,
    media_files.c.user_id,
    media_files.c.sha256,
    media_files.c.mime_type,
    media_files.c.original_name,
    media_files.c.description,
    media_files.c.byte_size,
    media_files.c.width,
    media_files.c.height,
    media_files.c.duration_ms,
    media_files.c.created_at,
    media_files.c.deleted_at,
)


def _metadata(mapping: RowMapping) -> MediaMetadata:
    return MediaMetadata(
        media_id=mapping["media_id"],
        user_id=UserId(mapping["user_id"]),
        sha256=mapping["sha256"],
        mime_type=mapping["mime_type"],
        original_name=mapping["original_name"],
        description=mapping["description"],
        byte_size=mapping["byte_size"],
        width=mapping["width"],
        height=mapping["height"],
        duration_ms=mapping["duration_ms"],
        created_at=mapping["created_at"],
        deleted_at=mapping["deleted_at"],
    )


class SqlMediaRepository:
    def __init__(
        self,
        session: Session,
        blob_store: MediaBlobStore | None = None,
    ) -> None:
        self._session = session
        self._blob_store = blob_store

    @property
    def uses_blob_store(self) -> bool:
        return self._blob_store is not None

    def add(self, record: MediaFile) -> None:
        self.add_many([record])

    def add_many(self, records: Sequence[MediaFile]) -> None:
        """Insert a batch of new media rows.

        Loads the taken storage-name set once instead of once per record, which
        matters for container imports that bring in hundreds of images.
        """
        if not records:
            return
        if self._blob_store is None:
            for record in records:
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
                        duration_ms=record.duration_ms,
                        content=record.content,
                        storage_name=None,
                        created_at=record.created_at,
                        deleted_at=record.deleted_at,
                    )
                )
            return

        with self._blob_store.lock:
            taken = self._all_storage_names()
            for record in records:
                storage_name = self._storage_for_hash(record.sha256)
                if storage_name is None or not self._blob_store.exists(
                    storage_name
                ):
                    storage_name = self._blob_store.unique_name(
                        record.created_at,
                        record.original_name,
                        record.mime_type,
                        taken=taken,
                    )
                taken.add(storage_name)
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
                        duration_ms=record.duration_ms,
                        content=None,
                        storage_name=storage_name,
                        created_at=record.created_at,
                        deleted_at=record.deleted_at,
                    )
                )
                self._blob_store.write(storage_name, record.content)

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

    def media_id_taken(self, media_id: UUID) -> bool:
        """Whether any user owns this media id (the primary key is global)."""
        row = self._session.execute(
            select(media_files.c.media_id)
            .where(media_files.c.media_id == media_id)
            .limit(1)
        ).first()
        return row is not None

    def get_storage_name(self, user_id: UserId, media_id: UUID) -> str | None:
        row = self._session.execute(
            select(media_files.c.storage_name).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        ).first()
        return None if row is None else row[0]

    def ensure_blob(self, user_id: UserId, media_id: UUID, data: bytes) -> None:
        """Repair a missing file for an existing row after a re-upload."""
        if self._blob_store is None:
            return
        storage_name = self.get_storage_name(user_id, media_id)
        if storage_name is None:
            return
        if not self._blob_store.exists(storage_name):
            self._blob_store.write(storage_name, data)

    def list_metadata(
        self,
        user_id: UserId,
        *,
        deleted: bool = False,
    ) -> Sequence[MediaMetadata]:
        condition = (
            media_files.c.deleted_at.is_not(None)
            if deleted
            else media_files.c.deleted_at.is_(None)
        )
        rows = self._session.execute(
            select(*_METADATA_COLUMNS)
            .where(media_files.c.user_id == user_id, condition)
            .order_by(
                media_files.c.deleted_at.desc()
                if deleted
                else media_files.c.created_at.desc(),
                media_files.c.media_id,
            )
        ).all()
        return [_metadata(row._mapping) for row in rows]

    def count_deleted(self, user_id: UserId) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(media_files)
                .where(
                    media_files.c.user_id == user_id,
                    media_files.c.deleted_at.is_not(None),
                )
            ).scalar_one()
        )

    def index_rows(self, user_id: UserId) -> Sequence[MediaIndexRow]:
        if self._blob_store is None:
            return ()
        rows = self._session.execute(
            select(
                media_files.c.media_id,
                media_files.c.created_at,
                media_files.c.original_name,
                media_files.c.storage_name,
                media_files.c.sha256,
                media_files.c.byte_size,
                media_files.c.width,
                media_files.c.height,
                media_files.c.deleted_at,
            )
            .where(
                media_files.c.user_id == user_id,
                media_files.c.storage_name.is_not(None),
            )
            .order_by(media_files.c.created_at, media_files.c.media_id)
        ).all()
        return [
            MediaIndexRow(
                created_at=row.created_at,
                original_name=row.original_name,
                storage_name=row.storage_name,
                sha256=row.sha256,
                byte_size=row.byte_size,
                width=row.width,
                height=row.height,
                media_id=row.media_id,
                deleted_at=row.deleted_at,
            )
            for row in rows
        ]

    def get_metadata(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> MediaMetadata | None:
        conditions = [
            media_files.c.user_id == user_id,
            media_files.c.media_id == media_id,
        ]
        if not include_deleted:
            conditions.append(media_files.c.deleted_at.is_(None))
        row = self._session.execute(
            select(*_METADATA_COLUMNS).where(*conditions)
        ).first()
        return None if row is None else _metadata(row._mapping)

    def set_deleted(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
        deleted_at: datetime | None,
    ) -> list[UUID]:
        ids = list(dict.fromkeys(media_ids))
        if not ids:
            return []
        self._session.execute(
            media_files.update()
            .where(
                media_files.c.user_id == user_id,
                media_files.c.media_id.in_(ids),
            )
            .values(deleted_at=deleted_at)
        )
        return ids

    def rename(self, user_id: UserId, media_id: UUID, name: str) -> bool:
        result = self._session.execute(
            media_files.update()
            .where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
            .values(original_name=name)
        )
        return bool(cast(CursorResult[Any], result).rowcount)

    def set_description(
        self,
        user_id: UserId,
        media_id: UUID,
        description: str | None,
    ) -> bool:
        result = self._session.execute(
            media_files.update()
            .where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
            .values(description=description)
        )
        return bool(cast(CursorResult[Any], result).rowcount)

    def list_tags(
        self,
        user_id: UserId,
        *,
        deleted: bool = False,
    ) -> Mapping[UUID, tuple[str, ...]]:
        condition = (
            media_files.c.deleted_at.is_not(None)
            if deleted
            else media_files.c.deleted_at.is_(None)
        )
        rows = self._session.execute(
            select(media_tags.c.media_id, media_tags.c.tag)
            .select_from(
                media_tags.join(
                    media_files,
                    and_(
                        media_files.c.user_id == media_tags.c.user_id,
                        media_files.c.media_id == media_tags.c.media_id,
                    ),
                )
            )
            .where(media_tags.c.user_id == user_id, condition)
            .order_by(media_tags.c.media_id, media_tags.c.tag)
        ).all()
        grouped: dict[UUID, list[str]] = {}
        for media_id, tag in rows:
            grouped.setdefault(media_id, []).append(tag)
        return {media_id: tuple(tags) for media_id, tags in grouped.items()}

    def get_tags(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> tuple[str, ...]:
        conditions = [
            media_tags.c.user_id == user_id,
            media_tags.c.media_id == media_id,
        ]
        if not include_deleted:
            conditions.append(
                media_tags.c.media_id.in_(
                    select(media_files.c.media_id).where(
                        media_files.c.user_id == user_id,
                        media_files.c.deleted_at.is_(None),
                    )
                )
            )
        rows = self._session.execute(
            select(media_tags.c.tag)
            .where(*conditions)
            .order_by(media_tags.c.tag)
        ).all()
        return tuple(row[0] for row in rows)

    def set_tags(
        self,
        user_id: UserId,
        media_id: UUID,
        tags: Sequence[str],
        created_at: datetime,
    ) -> None:
        self._session.execute(
            delete(media_tags).where(
                media_tags.c.user_id == user_id,
                media_tags.c.media_id == media_id,
            )
        )
        if tags:
            self._session.execute(
                insert(media_tags),
                [
                    {
                        "user_id": user_id,
                        "media_id": media_id,
                        "tag": tag,
                        "created_at": created_at,
                    }
                    for tag in tags
                ],
            )

    def rename_tag(
        self,
        user_id: UserId,
        old: str,
        new: str,
        created_at: datetime,
    ) -> int:
        media_ids = [
            row[0]
            for row in self._session.execute(
                select(media_tags.c.media_id).where(
                    media_tags.c.user_id == user_id,
                    media_tags.c.tag == old,
                    media_tags.c.media_id.in_(
                        select(media_files.c.media_id).where(
                            media_files.c.user_id == user_id,
                            media_files.c.deleted_at.is_(None),
                        )
                    ),
                )
            ).all()
        ]
        if not media_ids:
            return 0
        existing_targets = {
            row[0]
            for row in self._session.execute(
                select(media_tags.c.media_id).where(
                    media_tags.c.user_id == user_id,
                    media_tags.c.tag == new,
                    media_tags.c.media_id.in_(
                        select(media_files.c.media_id).where(
                            media_files.c.user_id == user_id,
                            media_files.c.deleted_at.is_(None),
                        )
                    ),
                )
            ).all()
        }
        missing = [media_id for media_id in media_ids if media_id not in existing_targets]
        if missing:
            self._session.execute(
                insert(media_tags),
                [
                    {
                        "user_id": user_id,
                        "media_id": media_id,
                        "tag": new,
                        "created_at": created_at,
                    }
                    for media_id in missing
                ],
            )
        self._session.execute(
            delete(media_tags).where(
                media_tags.c.user_id == user_id,
                media_tags.c.tag == old,
                media_tags.c.media_id.in_(
                    select(media_files.c.media_id).where(
                        media_files.c.user_id == user_id,
                        media_files.c.deleted_at.is_(None),
                    )
                ),
            )
        )
        return len(media_ids)

    def delete_tag(self, user_id: UserId, tag: str) -> int:
        media_ids = [
            row[0]
            for row in self._session.execute(
                select(media_tags.c.media_id).where(
                    media_tags.c.user_id == user_id,
                    media_tags.c.tag == tag,
                    media_tags.c.media_id.in_(
                        select(media_files.c.media_id).where(
                            media_files.c.user_id == user_id,
                            media_files.c.deleted_at.is_(None),
                        )
                    ),
                )
            ).all()
        ]
        if media_ids:
            self._session.execute(
                delete(media_tags).where(
                    media_tags.c.user_id == user_id,
                    media_tags.c.tag == tag,
                    media_tags.c.media_id.in_(
                        select(media_files.c.media_id).where(
                            media_files.c.user_id == user_id,
                            media_files.c.deleted_at.is_(None),
                        )
                    ),
                )
            )
        return len(media_ids)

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
        if self._blob_store is not None:
            storage_name = row._mapping["storage_name"]
            if not storage_name:
                raise MediaBlobMissing("")
            content = self._blob_store.read(storage_name)
        else:
            content = row._mapping["content"]
            if content is None:
                raise MediaBlobMissing("")
        return MediaFile(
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
            content=content,
        )

    def purge(self, user_id: UserId, media_id: UUID) -> list[MediaBlobRef]:
        row = self._session.execute(
            select(media_files.c.sha256, media_files.c.storage_name).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        ).first()
        if row is None:
            return []
        self._session.execute(
            delete(media_tags).where(
                media_tags.c.user_id == user_id,
                media_tags.c.media_id == media_id,
            )
        )
        self._session.execute(
            delete(media_files).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id == media_id,
            )
        )
        return [MediaBlobRef(sha256=row.sha256, storage_name=row.storage_name)]

    def purge_many(
        self, user_id: UserId, media_ids: Sequence[UUID]
    ) -> list[MediaBlobRef]:
        ids = list(media_ids)
        if not ids:
            return []
        rows = self._session.execute(
            select(media_files.c.sha256, media_files.c.storage_name).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id.in_(ids),
            )
        ).all()
        self._session.execute(
            delete(media_tags).where(
                media_tags.c.user_id == user_id,
                media_tags.c.media_id.in_(ids),
            )
        )
        self._session.execute(
            delete(media_files).where(
                media_files.c.user_id == user_id,
                media_files.c.media_id.in_(ids),
            )
        )
        return [
            MediaBlobRef(sha256=row.sha256, storage_name=row.storage_name)
            for row in rows
        ]

    def release_blobs(self, refs: Sequence[MediaBlobRef]) -> None:
        """Remove files whose hash is no longer referenced by any row."""
        if self._blob_store is None:
            return
        with self._blob_store.lock:
            seen: set[str] = set()
            for ref in refs:
                if ref.sha256 in seen:
                    continue
                seen.add(ref.sha256)
                referenced = self._session.execute(
                    select(literal(1))
                    .where(media_files.c.sha256 == ref.sha256)
                    .limit(1)
                ).first()
                if referenced is not None:
                    continue
                if ref.storage_name:
                    try:
                        self._blob_store.path(ref.storage_name).unlink(
                            missing_ok=True
                        )
                    except (OSError, ValueError):
                        continue

    # -- helpers -----------------------------------------------------------

    def _storage_for_hash(self, sha256: str) -> str | None:
        if self._blob_store is None:
            return None
        row = self._session.execute(
            select(media_files.c.storage_name)
            .where(
                media_files.c.sha256 == sha256,
                media_files.c.storage_name.is_not(None),
            )
            .limit(1)
        ).first()
        return None if row is None else row[0]

    def _all_storage_names(self) -> set[str]:
        rows = self._session.execute(
            select(media_files.c.storage_name).where(
                media_files.c.storage_name.is_not(None)
            )
        ).all()
        return {row[0] for row in rows if row[0]}
