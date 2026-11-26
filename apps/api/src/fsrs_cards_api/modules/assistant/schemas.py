"""Pydantic request/response schemas for the assistant proposal API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from fsrs_cards_api.modules.content.importance import INT_TO_TIER, validate_tier


class CreateNoteProposalSchema(BaseModel):
    deck_id: UUID
    note_type: str = Field(min_length=1, max_length=40)
    fields: dict[str, str]
    tags: list[str] = Field(default_factory=list)
    importance_tier: Literal["a", "b", "c"] = "c"
    retention_override: float | None = Field(default=None, ge=0.80, le=0.97)

    @field_validator("importance_tier", mode="before")
    @classmethod
    def _normalize_importance(cls, value: object) -> str:
        """Accept a/b/c and the legacy 1-3 integer; default to c."""
        if value is None or value == "":
            return "c"
        try:
            return INT_TO_TIER[validate_tier(value)]  # type: ignore[arg-type]
        except ValueError as exc:
            raise ValueError(str(exc)) from exc
    label: str | None = Field(default=None, max_length=200)


class CreateProposalBatchSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    kind: Literal["create_notes"] = "create_notes"
    title: str | None = Field(default=None, max_length=200)
    source_provider: str | None = Field(default=None, max_length=32)
    source_model: str | None = Field(default=None, max_length=64)
    context_hash: str | None = Field(default=None, max_length=64)
    provenance_tag: bool = True
    items: list[CreateNoteProposalSchema] = Field(min_length=1, max_length=100)


class SelectionScopeSchema(BaseModel):
    note_ids: list[UUID] = Field(default_factory=list, max_length=100)
    query: str = Field(default="", max_length=1_000)


class SelectionRequestSchema(BaseModel):
    scope: SelectionScopeSchema
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=50)


class SelectionNoteOut(BaseModel):
    note_id: UUID
    note_type: str
    deck_id: UUID
    preview: str
    tags: list[str]


class SelectionPageOut(BaseModel):
    total: int
    offset: int
    limit: int
    has_more: bool
    items: list[SelectionNoteOut]


class CreateTagProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    mode: Literal["add", "remove", "replace"]
    tags: list[str] = Field(min_length=1, max_length=20)
    note_ids: list[UUID] | None = Field(default=None, max_length=100)
    query: str | None = Field(default=None, max_length=1_000)
    selection: SelectionScopeSchema | None = None


class FieldRewriteSchema(BaseModel):
    note_id: UUID
    fields: dict[str, str]
    reason: str | None = Field(default=None, max_length=500)


class CreateUpdateProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    items: list[FieldRewriteSchema] = Field(min_length=1, max_length=20)
    selection: SelectionScopeSchema | None = None


class NewDeckSchema(BaseModel):
    key: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    parent_key: str | None = Field(default=None, max_length=40)
    parent_id: UUID | None = None
    preset_id: UUID | None = None


class CreateDeckProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    decks: list[NewDeckSchema] = Field(min_length=1, max_length=20)


class CreateMoveProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    deck_id: UUID
    note_ids: list[UUID] | None = Field(default=None, max_length=100)
    query: str | None = Field(default=None, max_length=1_000)
    selection: SelectionScopeSchema | None = None


class ProposalItemOut(BaseModel):
    item_id: UUID
    ordinal: int
    kind: str
    status: str
    label: str | None
    target_note_id: UUID | None
    target_deck_id: UUID | None
    target_note_type_id: UUID | None
    content_hash: str | None
    payload: dict[str, Any]
    validation: dict[str, Any] | None
    before: dict[str, Any] | None
    result: dict[str, Any] | None


class ProposalBatchOut(BaseModel):
    batch_id: UUID
    kind: str
    status: str
    title: str
    source_provider: str | None
    source_model: str | None
    created_at: datetime
    decided_at: datetime | None
    applied_at: datetime | None
    error: str | None
    counts: dict[str, int]
    items: list[ProposalItemOut]


class InboxDeckOut(BaseModel):
    deck_id: UUID | None
    deck_name: str
    deck_path: str
    pending_items: int
    batch_ids: list[UUID]


class InboxSummaryOut(BaseModel):
    pending_batches: int
    pending_items: int
    by_deck: list[InboxDeckOut]
    by_kind: dict[str, int]
