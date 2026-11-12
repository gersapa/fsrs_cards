"""Media module ports."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Protocol, Self
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import MediaUsageReferencePage

from .models import (
    MediaBlobRef,
    MediaFile,
    MediaIndexRow,
    MediaMetadata,
)


class MediaRepository(Protocol):
    def add(self, record: MediaFile) -> None: ...

    def add_many(self, records: Sequence[MediaFile]) -> None: ...

    def find_by_hash(self, user_id: UserId, sha256: str) -> MediaMetadata | None: ...

    def get_storage_name(self, user_id: UserId, media_id: UUID) -> str | None: ...

    def ensure_blob(self, user_id: UserId, media_id: UUID, data: bytes) -> None: ...

    def index_rows(self, user_id: UserId) -> Sequence[MediaIndexRow]: ...

    def get_metadata(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> MediaMetadata | None: ...

    def list_metadata(
        self,
        user_id: UserId,
        *,
        deleted: bool = False,
    ) -> Sequence[MediaMetadata]: ...

    def count_deleted(self, user_id: UserId) -> int: ...

    def set_deleted(
        self,
        user_id: UserId,
        media_ids: Sequence[UUID],
        deleted_at: datetime | None,
    ) -> list[UUID]: ...

    def rename(self, user_id: UserId, media_id: UUID, name: str) -> bool: ...

    def list_tags(
        self,
        user_id: UserId,
        *,
        deleted: bool = False,
    ) -> Mapping[UUID, tuple[str, ...]]: ...

    def get_tags(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> tuple[str, ...]: ...

    def set_tags(
        self,
        user_id: UserId,
        media_id: UUID,
        tags: Sequence[str],
        created_at: datetime,
    ) -> None: ...

    def rename_tag(
        self,
        user_id: UserId,
        old: str,
        new: str,
        created_at: datetime,
    ) -> int: ...

    def delete_tag(self, user_id: UserId, tag: str) -> int: ...

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile | None: ...

    def purge(self, user_id: UserId, media_id: UUID) -> list[MediaBlobRef]: ...

    def purge_many(
        self, user_id: UserId, media_ids: Sequence[UUID]
    ) -> list[MediaBlobRef]: ...

    def release_blobs(self, refs: Sequence[MediaBlobRef]) -> None: ...


class MediaUsagePort(Protocol):
    """Read-only view of how many live notes reference each media id.

    Implemented by the content module so the media module never reads the main
    library's tables.
    """

    def counts(self, user_id: UserId) -> Mapping[UUID, int]: ...

    def count(self, user_id: UserId, media_id: UUID) -> int: ...

    def references(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        limit: int,
    ) -> MediaUsageReferencePage: ...


class MediaUnitOfWork(Protocol):
    media: MediaRepository

    def __enter__(self) -> Self: ...

    def __exit__(self, *exc: object) -> None: ...

    def commit(self) -> None: ...

    def rollback(self) -> None: ...


class MediaUnitOfWorkFactory(Protocol):
    def __call__(self) -> MediaUnitOfWork: ...
