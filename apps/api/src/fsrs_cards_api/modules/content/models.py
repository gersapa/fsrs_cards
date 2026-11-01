"""Frozen content domain models.

The FSRS memory state stays in ``fsrs_core.domain.Card``; these models describe
authored content, taxonomy, and app-owned metadata only.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, UserId

from .errors import (
    InvalidDeck,
    InvalidGroup,
    InvalidNote,
    InvalidPriority,
    InvalidWeightProfile,
)

GroupKind = Literal["dynamic", "snapshot"]


def _clean_name(
    value: str,
    *,
    kind: str,
    limit: int,
    error: Callable[[str], Exception],
) -> str:
    name = value.strip()
    if not name:
        raise error(f"{kind} name must not be empty")
    if len(name) > limit:
        raise error(f"{kind} name must be at most {limit} characters")
    return name


def _validate_retention(value: float | None) -> None:
    if value is not None and not 0 < value < 1:
        raise InvalidDeck("retention override must be between 0 and 1")


@dataclass(frozen=True, slots=True)
class NoteTypeField:
    name: str
    field_type: str
    required: bool
    ordinal: int


@dataclass(frozen=True, slots=True)
class CardTemplate:
    id: UUID
    key: str
    name: str
    ordinal: int
    render: Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class NoteType:
    id: UUID
    key: str
    name: str
    schema_version: int
    fields: tuple[NoteTypeField, ...]
    templates: tuple[CardTemplate, ...]

    def template(self, key: str) -> CardTemplate:
        for template in self.templates:
            if template.key == key:
                return template
        raise InvalidNote(f"Note type {self.key!r} has no template {key!r}")

    @property
    def field_names(self) -> tuple[str, ...]:
        return tuple(field.name for field in self.fields)


@dataclass(frozen=True, slots=True)
class Deck:
    id: UUID
    user_id: UserId
    parent_id: UUID | None
    name: str
    preset_id: UUID
    retention_override: float | None
    position: int
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None

    def __post_init__(self) -> None:
        object.__setattr__(
            self,
            "name",
            _clean_name(self.name, kind="Deck", limit=100, error=InvalidDeck),
        )
        _validate_retention(self.retention_override)
        if self.position < 0:
            raise InvalidDeck("deck position must be non-negative")


@dataclass(frozen=True, slots=True)
class DeckCounts:
    deck_id: UUID
    new: int
    learn: int
    due: int
    total: int
    mature: int
    young: int


@dataclass(frozen=True, slots=True)
class NoteOption:
    id: UUID
    user_id: UserId
    note_id: UUID
    position: int
    text: str
    is_correct: bool
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None

    def __post_init__(self) -> None:
        if not 0 <= self.position <= 7:
            raise InvalidNote("option position must be between 0 and 7")
        if not self.text.strip():
            raise InvalidNote("option text must not be empty")


@dataclass(frozen=True, slots=True)
class Note:
    id: UUID
    user_id: UserId
    note_type_id: UUID
    note_type_key: str
    deck_id: UUID
    fields: Mapping[str, str]
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    tags: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class CardDefinition:
    id: UUID
    user_id: UserId
    note_id: UUID
    template_id: UUID
    template_key: str
    fsrs_card_id: CardId
    ordinal: int
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None

    def __post_init__(self) -> None:
        if self.ordinal < 0:
            raise InvalidNote("card ordinal must be non-negative")


@dataclass(frozen=True, slots=True)
class CardView:
    definition: CardDefinition
    card: Card
    priority: int


@dataclass(frozen=True, slots=True)
class NoteView:
    note: Note
    options: tuple[NoteOption, ...]
    cards: tuple[CardView, ...]
    tags: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class NotePage:
    items: tuple[NoteView, ...]
    next_cursor: UUID | None


@dataclass(frozen=True, slots=True)
class TagSummary:
    name: str
    note_count: int


@dataclass(frozen=True, slots=True)
class PriorityLabel:
    priority: int
    label: str

    def __post_init__(self) -> None:
        if not 1 <= self.priority <= 5:
            raise InvalidPriority(self.priority)
        if not self.label.strip():
            raise ValueError("priority label must not be empty")


@dataclass(frozen=True, slots=True)
class Group:
    id: UUID
    user_id: UserId
    name: str
    kind: GroupKind
    filter_schema_version: int
    filter_json: Mapping[str, Any]
    retention_override: float | None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    member_card_ids: tuple[CardId, ...] = ()

    def __post_init__(self) -> None:
        object.__setattr__(
            self,
            "name",
            _clean_name(self.name, kind="Group", limit=100, error=InvalidGroup),
        )
        if self.kind not in ("dynamic", "snapshot"):
            raise InvalidGroup("group kind must be dynamic or snapshot")
        if self.filter_schema_version < 1:
            raise InvalidGroup("filter schema version must be at least 1")
        _validate_retention(self.retention_override)


@dataclass(frozen=True, slots=True)
class WeightProfile:
    id: UUID
    user_id: UserId
    name: str
    weights: Mapping[UUID, int]
    created_at: datetime
    updated_at: datetime

    def __post_init__(self) -> None:
        object.__setattr__(
            self,
            "name",
            _clean_name(
                self.name,
                kind="Weight profile",
                limit=100,
                error=InvalidWeightProfile,
            ),
        )
        for deck_id, weight in self.weights.items():
            if not isinstance(deck_id, UUID):
                raise InvalidWeightProfile("deck IDs must be UUIDs")
            if not 0 <= weight <= 1000:
                raise InvalidWeightProfile("weights must be integer tenths 0..1000")


@dataclass(frozen=True, slots=True)
class CardRetention:
    card_id: CardId
    retention: float
    source: str


@dataclass(frozen=True, slots=True)
class CardFilter:
    """A scope selection shared by sessions, groups, and the browser."""

    deck_ids: tuple[UUID, ...] = ()
    include_subdecks: bool = True
    tag: str | None = None
    group_id: UUID | None = None
    card_ids: tuple[CardId, ...] = ()


@dataclass(frozen=True, slots=True)
class CardContext:
    card_id: CardId
    deck_id: UUID
    deck_retention_override: float | None


@dataclass(frozen=True, slots=True)
class CardOptionContent:
    option_id: UUID
    text: str
    is_correct: bool


@dataclass(frozen=True, slots=True)
class CardContent:
    card_id: CardId
    card_definition_id: UUID
    note_id: UUID
    note_type: str
    template: str
    ordinal: int
    question: str
    answer: str
    options: tuple[CardOptionContent, ...] = ()


@dataclass(frozen=True, slots=True)
class NoteOptionInput:
    text: str
    is_correct: bool
    option_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class CreateNoteCommand:
    note_type_key: str
    deck_id: UUID
    fields: Mapping[str, str]
    options: tuple[NoteOptionInput, ...] = ()
    tags: tuple[str, ...] = ()
    priority: int = 3


@dataclass(frozen=True, slots=True)
class UpdateNoteCommand:
    fields: Mapping[str, str] | None = None
    options: tuple[NoteOptionInput, ...] | None = None
    tags: tuple[str, ...] | None = None
    deck_id: UUID | None = None
    priority: int | None = None
