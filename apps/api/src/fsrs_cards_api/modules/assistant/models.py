"""Frozen domain models for assistant proposals."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fsrs_core.kernel.ids import UserId

ProposalKind = Literal["create_notes"]
ProposalStatus = Literal[
    "pending",
    "needs_fix",
    "applied",
    "rejected",
    "undone",
    "failed",
]
ProposalItemStatus = Literal[
    "pending",
    "invalid",
    "applied",
    "skipped",
    "rejected",
    "undone",
    "failed",
]


@dataclass(frozen=True, slots=True)
class CreateNoteProposal:
    """One note draft. Field keys are the target note type's real keys."""

    deck_id: UUID
    note_type_key: str
    fields: Mapping[str, str]
    tags: tuple[str, ...] = ()
    importance_tier: int = 3
    retention_override: float | None = None
    label: str | None = None


@dataclass(frozen=True, slots=True)
class SelectionScope:
    """An explicit note set or an Anki-style query."""

    note_ids: tuple[UUID, ...] = ()
    query: str = ""


@dataclass(frozen=True, slots=True)
class SelectionNote:
    note_id: UUID
    note_type_key: str
    deck_id: UUID
    preview: str
    tags: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class SelectionPage:
    total: int
    offset: int
    limit: int
    has_more: bool
    items: tuple[SelectionNote, ...]


@dataclass(frozen=True, slots=True)
class FieldRewrite:
    note_id: UUID
    fields: Mapping[str, str]
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class CreateUpdateProposalCommand:
    client_request_id: str
    title: str
    items: tuple[FieldRewrite, ...]
    selection: SelectionScope | None = None


@dataclass(frozen=True, slots=True)
class NewDeck:
    """One deck in a proposed tree.

    ``key`` is the client-side identifier used by other decks in the same batch
    to reference this one as their parent. It never reaches the database.
    """

    key: str
    name: str
    parent_key: str | None = None
    parent_id: UUID | None = None
    preset_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class CreateDeckProposalCommand:
    client_request_id: str
    title: str
    decks: tuple[NewDeck, ...]


@dataclass(frozen=True, slots=True)
class CreateMovesProposalCommand:
    client_request_id: str
    title: str
    deck_id: UUID
    note_ids: tuple[UUID, ...] = ()
    query: str = ""
    selection: SelectionScope | None = None


@dataclass(frozen=True, slots=True)
class CreateTagProposalCommand:
    client_request_id: str
    title: str
    mode: str
    tags: tuple[str, ...]
    note_ids: tuple[UUID, ...] = ()
    query: str = ""
    selection: SelectionScope | None = None


@dataclass(frozen=True, slots=True)
class CreateProposalBatchCommand:
    client_request_id: str
    title: str
    items: tuple[CreateNoteProposal, ...]
    source_provider: str | None = None
    source_model: str | None = None
    context_hash: str | None = None
    provenance_tag: bool = True


@dataclass(frozen=True, slots=True)
class ProposalItem:
    item_id: UUID
    batch_id: UUID
    user_id: UserId
    ordinal: int
    kind: str
    status: str
    payload: Mapping[str, Any]
    validation: Mapping[str, Any] | None
    before: Mapping[str, Any] | None
    result: Mapping[str, Any] | None
    target_note_id: UUID | None
    target_deck_id: UUID | None
    target_note_type_id: UUID | None
    label: str | None
    content_hash: str | None
    created_at: datetime
    decided_at: datetime | None


@dataclass(frozen=True, slots=True)
class ProposalBatch:
    batch_id: UUID
    user_id: UserId
    client_request_id: str
    kind: str
    status: str
    title: str
    source_provider: str | None
    source_model: str | None
    context_hash: str | None
    created_at: datetime
    decided_at: datetime | None
    applied_at: datetime | None
    error: str | None
    items: tuple[ProposalItem, ...] = ()


@dataclass(frozen=True, slots=True)
class ProposalEvent:
    event_id: UUID
    user_id: UserId
    batch_id: UUID
    item_id: UUID | None
    event: str
    detail: Mapping[str, Any] | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class InboxDeckCount:
    deck_id: UUID | None
    deck_name: str
    deck_path: str
    pending_items: int
    batch_ids: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class InboxSummary:
    pending_batches: int
    pending_items: int
    by_deck: tuple[InboxDeckCount, ...]
    by_kind: Mapping[str, int]
