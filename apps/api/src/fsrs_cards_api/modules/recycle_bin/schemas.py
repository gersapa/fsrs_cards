"""API schemas for the content Recycle Bin."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

EntryKind = Literal["note", "card", "document"]
KindFilter = Literal["all", "notes", "cards", "documents"]
BlockedReason = Literal[
    "deck_deleted", "template_removed", "note_deleted", "card_exists"
]


class RecycleBinEntryOut(BaseModel):
    kind: EntryKind
    id: UUID
    note_id: UUID | None
    card_id: UUID | None
    card_definition_id: UUID | None
    title: str
    deck_id: UUID | None
    deck_path: str | None
    note_type_name: str | None
    template_name: str | None
    card_count: int
    deleted_at: datetime
    blocked_reason: BlockedReason | None


class RecycleBinCountsOut(BaseModel):
    notes: int
    cards: int
    total: int
    documents: int = 0


class RecycleBinPageOut(BaseModel):
    entries: list[RecycleBinEntryOut]
    total: int
    counts: RecycleBinCountsOut
    limit: int
    offset: int


class RecycleBinNoteIdsSchema(BaseModel):
    note_ids: list[UUID] = Field(min_length=1, max_length=500)


class RecycleBinCardDefinitionIdsSchema(BaseModel):
    card_definition_ids: list[UUID] = Field(min_length=1, max_length=500)


class RecycleBinDocumentIdsSchema(BaseModel):
    document_ids: list[UUID] = Field(min_length=1, max_length=500)


class RecycleBinBlockedOut(BaseModel):
    id: UUID
    reason: BlockedReason


class RecycleBinRestoreOut(BaseModel):
    restored: list[UUID]
    blocked: list[RecycleBinBlockedOut]
    missing: list[UUID]
    restored_cards: int


class RecycleBinPurgeOut(BaseModel):
    purged: list[UUID]
    blocked: list[RecycleBinBlockedOut]
    missing: list[UUID]
    purged_cards: int
    review_logs_deleted: int


class RecycleBinEmptyOut(BaseModel):
    notes_purged: int
    cards_purged: int
    review_logs_deleted: int
    documents_purged: int = 0
