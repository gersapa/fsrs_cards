"""Ports for the content Recycle Bin."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import CardDefinition
from fsrs_cards_api.modules.content.ports import ContentUnitOfWork

from .models import KindFilter, PurgeCounts, RecycleBinPage


class RecycleBinRepository(Protocol):
    def list_page(
        self,
        user_id: UserId,
        *,
        kind: KindFilter,
        query: str | None,
        limit: int,
        offset: int,
    ) -> RecycleBinPage: ...

    def list_deleted_note_ids(self, user_id: UserId) -> tuple[UUID, ...]: ...

    def list_deleted_document_ids(self, user_id: UserId) -> tuple[UUID, ...]: ...

    def restore_document(
        self,
        user_id: UserId,
        document_id: UUID,
        now: datetime,
    ) -> bool: ...

    def purge_document(self, user_id: UserId, document_id: UUID) -> bool: ...

    def list_deleted_card_definition_ids(
        self, user_id: UserId
    ) -> tuple[UUID, ...]: ...

    def definitions_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Sequence[CardDefinition]: ...

    def template_state(
        self,
        user_id: UserId,
        template_id: UUID,
    ) -> tuple[UUID, datetime | None] | None:
        """Return ``(note_type_id, deleted_at)`` for a template."""
        ...

    def has_active_binding(
        self,
        user_id: UserId,
        *,
        note_id: UUID,
        template_id: UUID,
        ordinal: int,
    ) -> bool:
        """Whether an active card already owns this note/template/ordinal."""
        ...

    def lock_note(self, user_id: UserId, note_id: UUID) -> None: ...

    def lock_definition(
        self, user_id: UserId, definition_id: UUID
    ) -> None: ...

    def purge_note(self, user_id: UserId, note_id: UUID) -> PurgeCounts: ...

    def purge_card(
        self, user_id: UserId, definition_id: UUID
    ) -> PurgeCounts: ...

    def rebuild_statistics(self, user_id: UserId) -> None:
        """Rebuild the statistics projection once after a purge operation."""
        ...

    def delete_orphaned_hidden_note_types(self, user_id: UserId) -> int:
        """Remove hidden custom types that no longer own a note or card."""
        ...


class RecycleBinUnitOfWork(ContentUnitOfWork, Protocol):
    recycle_bin: RecycleBinRepository


class RecycleBinUnitOfWorkFactory(Protocol):
    def __call__(self) -> RecycleBinUnitOfWork: ...
