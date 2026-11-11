"""Media module ports."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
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

    def find_by_hash(self, user_id: UserId, sha256: str) -> MediaMetadata | None: ...

    def get_storage_name(self, user_id: UserId, media_id: UUID) -> str | None: ...

    def ensure_blob(self, user_id: UserId, media_id: UUID, data: bytes) -> None: ...

    def list_metadata(self, user_id: UserId) -> Sequence[MediaMetadata]: ...

    def index_rows(self, user_id: UserId) -> Sequence[MediaIndexRow]: ...

    def get_metadata(self, user_id: UserId, media_id: UUID) -> MediaMetadata | None: ...

    def get_content(self, user_id: UserId, media_id: UUID) -> MediaFile | None: ...

    def delete(self, user_id: UserId, media_id: UUID) -> list[MediaBlobRef]: ...

    def delete_many(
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
