"""Recycle-bin domain models shared by the service, ports, and API."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

EntryKind = Literal["note", "card", "document"]
KindFilter = Literal["all", "notes", "cards", "documents"]
BlockedReason = Literal[
    "deck_deleted", "template_removed", "note_deleted", "card_exists"
]


@dataclass(frozen=True, slots=True)
class RecycleBinEntry:
    kind: EntryKind
    entry_id: UUID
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


@dataclass(frozen=True, slots=True)
class RecycleBinPage:
    entries: tuple[RecycleBinEntry, ...]
    total: int
    note_count: int
    card_count: int
    document_count: int = 0


@dataclass(frozen=True, slots=True)
class BlockedEntry:
    entry_id: UUID
    reason: BlockedReason


@dataclass(frozen=True, slots=True)
class RestoreOutcome:
    restored: tuple[UUID, ...]
    blocked: tuple[BlockedEntry, ...]
    missing: tuple[UUID, ...]
    restored_cards: int = 0


@dataclass(frozen=True, slots=True)
class PurgeOutcome:
    purged: tuple[UUID, ...]
    blocked: tuple[BlockedEntry, ...]
    missing: tuple[UUID, ...]
    purged_cards: int = 0
    review_logs_deleted: int = 0


@dataclass(frozen=True, slots=True)
class EmptyOutcome:
    notes_purged: int
    cards_purged: int
    review_logs_deleted: int
    documents_purged: int = 0


@dataclass(frozen=True, slots=True)
class PurgeCounts:
    card_ids: tuple[UUID, ...]
    review_logs_deleted: int

    @property
    def cards_purged(self) -> int:
        return len(self.card_ids)
