"""Pydantic request/response schemas for the content API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class OptionInputSchema(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    is_correct: bool = False
    option_id: UUID | None = None


class NoteCreateSchema(BaseModel):
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    fields: dict[str, str]
    options: list[OptionInputSchema] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    priority: int = Field(default=3, ge=1, le=5)


class NoteUpdateSchema(BaseModel):
    fields: dict[str, str] | None = None
    options: list[OptionInputSchema] | None = None
    tags: list[str] | None = None
    deck_id: UUID | None = None
    priority: int | None = Field(default=None, ge=1, le=5)


class DeckCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    preset_id: UUID
    parent_id: UUID | None = None
    retention_override: float | None = Field(default=None, gt=0, lt=1)
    position: int | None = Field(default=None, ge=0)


class DeckUpdateSchema(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    preset_id: UUID | None = None
    parent_id: UUID | None = None
    retention_override: float | None = Field(default=None, gt=0, lt=1)
    position: int | None = Field(default=None, ge=0)


class DeckMoveSchema(BaseModel):
    parent_id: UUID | None = None
    position: int = Field(default=0, ge=0)


class PresetCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    desired_retention: float = Field(default=0.9, gt=0, lt=1)
    parameters: list[float] | None = None
    learning_steps: list[int] | None = None
    relearning_steps: list[int] | None = None
    maximum_interval: int = Field(default=36500, ge=1)
    enable_fuzzing: bool = True
    new_per_day: int = Field(default=20, ge=0)
    reviews_per_day: int = Field(default=200, ge=0)


class PresetUpdateSchema(BaseModel):
    version: int = Field(ge=0)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    desired_retention: float | None = Field(default=None, gt=0, lt=1)
    parameters: list[float] | None = None
    learning_steps: list[int] | None = None
    relearning_steps: list[int] | None = None
    maximum_interval: int | None = Field(default=None, ge=1)
    enable_fuzzing: bool | None = None
    new_per_day: int | None = Field(default=None, ge=0)
    reviews_per_day: int | None = Field(default=None, ge=0)


class SettingsUpdateSchema(BaseModel):
    version: int = Field(ge=0)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    day_start_hour: int | None = Field(default=None, ge=0, le=23)
    default_preset_id: UUID | None = None


class PriorityLabelSchema(BaseModel):
    priority: int = Field(ge=1, le=5)
    label: str = Field(min_length=1, max_length=40)


class PriorityLabelsUpdateSchema(BaseModel):
    labels: list[PriorityLabelSchema]


class CardPriorityUpdateSchema(BaseModel):
    priority: int = Field(ge=1, le=5)


class GroupCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["dynamic", "snapshot"]
    filter: dict[str, Any] = Field(default_factory=dict)
    retention_override: float | None = Field(default=None, gt=0, lt=1)


class GroupUpdateSchema(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    filter: dict[str, Any] | None = None
    retention_override: float | None = Field(default=None, gt=0, lt=1)


class GroupMembersUpdateSchema(BaseModel):
    card_ids: list[UUID]


class WeightProfileCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    weights: dict[UUID, int]


class WeightProfileUpdateSchema(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    weights: dict[UUID, int] | None = None


# -- responses -------------------------------------------------------------


class NoteTypeFieldOut(BaseModel):
    name: str
    field_type: str
    required: bool
    ordinal: int


class CardTemplateOut(BaseModel):
    template_id: UUID
    key: str
    name: str
    ordinal: int
    render: dict[str, Any]


class NoteTypeOut(BaseModel):
    note_type_id: UUID
    key: str
    name: str
    fields: list[NoteTypeFieldOut]
    templates: list[CardTemplateOut]


class DeckOut(BaseModel):
    deck_id: UUID
    parent_id: UUID | None
    name: str
    preset_id: UUID
    retention_override: float | None
    position: int
    created_at: datetime
    updated_at: datetime


class DeckCountsOut(BaseModel):
    deck_id: UUID
    new: int
    learn: int
    due: int
    total: int
    mature: int
    young: int


class NoteOptionOut(BaseModel):
    option_id: UUID
    position: int
    text: str
    is_correct: bool


class CardOut(BaseModel):
    card_definition_id: UUID
    card_id: UUID
    template: str
    ordinal: int
    priority: int
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None


class NoteOut(BaseModel):
    note_id: UUID
    note_type: str
    deck_id: UUID
    fields: dict[str, str]
    options: list[NoteOptionOut]
    tags: list[str]
    cards: list[CardOut]
    created_at: datetime
    updated_at: datetime


class NotePageOut(BaseModel):
    items: list[NoteOut]
    next_cursor: UUID | None


class CardPriorityOut(BaseModel):
    card_id: UUID
    priority: int


class CardRetentionOut(BaseModel):
    card_id: UUID
    retention: float
    source: str


class PriorityLabelOut(BaseModel):
    priority: int
    label: str


class PresetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    preset_id: UUID
    name: str
    desired_retention: float
    parameters: list[float]
    learning_steps: list[int]
    relearning_steps: list[int]
    maximum_interval: int
    enable_fuzzing: bool
    new_per_day: int
    reviews_per_day: int
    version: int
    created_at: datetime
    updated_at: datetime


class SettingsOut(BaseModel):
    timezone: str
    day_start_hour: int
    default_preset_id: UUID | None
    version: int


class TagOut(BaseModel):
    name: str
    note_count: int


class GroupOut(BaseModel):
    group_id: UUID
    name: str
    kind: str
    filter: dict[str, Any]
    filter_schema_version: int
    retention_override: float | None
    member_card_ids: list[UUID]
    created_at: datetime
    updated_at: datetime


class WeightProfileOut(BaseModel):
    profile_id: UUID
    name: str
    weights: dict[UUID, int]
    created_at: datetime
    updated_at: datetime
