"""Request/response schemas for the external assistant bridge."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from fsrs_cards_api.modules.retrieval.schemas import RetrievalSearchOut


class BridgeDeckOut(BaseModel):
    deck_id: UUID
    name: str
    parent_id: UUID | None
    position: int


class BridgeTagOut(BaseModel):
    name: str
    note_count: int


class BridgeFieldOut(BaseModel):
    name: str
    required: bool
    field_type: str
    ordinal: int
    exclude_from_search: bool


class BridgeTemplateOut(BaseModel):
    key: str
    name: str
    ordinal: int
    render: dict[str, Any]


class BridgeNoteTypeOut(BaseModel):
    note_type_id: UUID
    key: str
    name: str
    kind: str
    allows_multiple_correct: bool
    fields: list[BridgeFieldOut]
    templates: list[BridgeTemplateOut]


class BridgeSearchSchema(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    limit: int = Field(default=20, ge=1, le=50)


class BridgeCardOut(BaseModel):
    card_id: UUID
    note_id: UUID
    deck_id: UUID
    deck_path: str
    note_type: str
    template_name: str
    fields: dict[str, str]
    field_names: list[str]
    tags: list[str]
    sort_field: str


class BridgeSearchOut(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[BridgeCardOut]


class BridgeNoteSchema(BaseModel):
    note_id: UUID


class BridgeCardRefOut(BaseModel):
    card_id: UUID
    card_definition_id: UUID
    template: str
    ordinal: int


class BridgeNoteOut(BaseModel):
    note_id: UUID
    note_type: str
    deck_id: UUID
    fields: dict[str, str]
    tags: list[str]
    content_hash: str
    revision: int
    cards: list[BridgeCardRefOut]


class BridgeNoteTypeSchema(BaseModel):
    note_type: str = Field(min_length=1, max_length=100)


class BridgeFindRelatedSchema(BaseModel):
    query: str | None = Field(default=None, max_length=1_000)
    note_id: UUID | None = None
    filter: str = Field(default="", max_length=1_000)
    limit: int = Field(default=10, ge=1, le=30)


class BridgeFindRelatedOut(RetrievalSearchOut):
    pass


class BridgePresetOut(BaseModel):
    preset_id: UUID
    name: str


class BridgeNewDeckSchema(BaseModel):
    key: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    parent_key: str | None = Field(default=None, max_length=40)
    parent_id: UUID | None = None
    preset_id: UUID | None = None


class BridgeDeckProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    decks: list[BridgeNewDeckSchema] = Field(min_length=1, max_length=20)


class BridgeMoveProposalSchema(BaseModel):
    client_request_id: str = Field(min_length=8, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    deck_id: UUID
    note_ids: list[UUID] | None = Field(default=None, max_length=100)
    query: str | None = Field(default=None, max_length=1_000)
