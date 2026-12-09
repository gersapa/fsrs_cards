"""Frozen content domain models.

The FSRS memory state stays in ``fsrs_core.domain.Card``; these models describe
authored content, taxonomy, and app-owned metadata only.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, NamedTuple
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_calendar import StudyCalendar

from .errors import (
    InvalidDeck,
    InvalidGroup,
    InvalidNote,
    InvalidWeightProfile,
)
from .rsd import RsdCondition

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


def _validate_daily_limit(value: int | None, *, field: str) -> None:
    if value is not None and value < 0:
        raise InvalidDeck(f"{field} must be non-negative")


@dataclass(frozen=True, slots=True)
class NoteTypeField:
    name: str
    field_type: str
    required: bool
    ordinal: int
    description: str | None = None
    font_name: str | None = None
    font_size: int | None = None
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


@dataclass(frozen=True, slots=True)
class NoteTypeTemplateEdit:
    """One template row as submitted by the Cards window."""

    name: str
    original_key: str | None = None
    question: str | None = None
    answer: str | None = None
    requires_field: str | None = None
    answer_mode: str | None = None
    css: str | None = None


@dataclass(frozen=True, slots=True)
class NoteTypeFieldEdit:
    """One field row as submitted by the Fields window."""

    name: str
    original_name: str | None = None
    description: str | None = None
    font_name: str | None = None
    font_size: int | None = None
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


@dataclass(frozen=True, slots=True)
class CardTemplate:
    id: UUID
    key: str
    name: str
    ordinal: int
    render: Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class BuiltinNoteTypeState:
    """A shared default type plus this user's overrides, for the Restore list."""

    id: UUID
    key: str
    name: str
    current_name: str
    hidden: bool
    modified: bool


@dataclass(frozen=True, slots=True)
class NoteType:
    id: UUID
    user_id: UserId | None
    key: str
    name: str
    schema_version: int
    fields: tuple[NoteTypeField, ...]
    templates: tuple[CardTemplate, ...]
    latex_header: str | None = None
    latex_footer: str | None = None
    latex_svg: bool = False
    sort_field_ordinal: int = 0
    allows_multiple_correct: bool = False
    quick_add: bool = False

    @property
    def is_builtin(self) -> bool:
        return self.user_id is None

    def template(self, key: str) -> CardTemplate:
        for template in self.templates:
            if template.key == key:
                return template
        raise InvalidNote(f"Note type {self.key!r} has no template {key!r}")

    @property
    def field_names(self) -> tuple[str, ...]:
        return tuple(field.name for field in self.fields)

    @property
    def kind(self) -> str:
        """The presentation kind shared by this note type's templates."""
        kinds = {str(template.render.get("kind", "basic")) for template in self.templates}
        if "image_occlusion" in kinds:
            return "image_occlusion"
        if "multiple_choice" in kinds:
            return "multiple_choice"
        if "cloze" in kinds:
            return "cloze"
        return "basic"

    @property
    def supports_options(self) -> bool:
        return any(
            template.render.get("kind") == "multiple_choice"
            for template in self.templates
        )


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
    branch_importance_tenths: int = 50
    new_per_day: int | None = None
    reviews_per_day: int | None = None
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
        if not 10 <= self.branch_importance_tenths <= 99:
            raise InvalidDeck(
                "branch importance must be between 10 and 99 tenths"
            )
        _validate_daily_limit(self.new_per_day, field="new_per_day")
        _validate_daily_limit(self.reviews_per_day, field="reviews_per_day")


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
        if not 0 <= self.position <= 11:
            raise InvalidNote("option position must be between 0 and 11")
        if not self.text.strip():
            raise InvalidNote("option text must not be empty")


@dataclass(frozen=True, slots=True)
class Note:
    id: UUID
    guid: str
    user_id: UserId
    note_type_id: UUID
    note_type_key: str
    deck_id: UUID
    fields: Mapping[str, str]
    content_hash: str
    revision: int
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    deleted_reason: str | None = None
    deletion_batch_id: UUID | None = None
    tags: tuple[str, ...] = ()
    # Explicit note importance tier (1-3); None falls back to the global c tier.
    importance: int | None = None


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
    deleted_reason: str | None = None
    deletion_batch_id: UUID | None = None

    def __post_init__(self) -> None:
        if self.ordinal < 0:
            raise InvalidNote("card ordinal must be non-negative")


@dataclass(frozen=True, slots=True)
class CardView:
    definition: CardDefinition
    card: Card
    importance: int = 3
    importance_source: str = "default"


@dataclass(frozen=True, slots=True)
class NoteView:
    note: Note
    options: tuple[NoteOption, ...]
    cards: tuple[CardView, ...]
    tags: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class NoteReference:
    """Minimal note projection for media usage details."""

    note_id: UUID
    fields: object
    sort_text: str
    answer_text: str
    deck_id: UUID
    deck_path: str
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class NotePage:
    items: tuple[NoteView, ...]
    next_cursor: UUID | None


@dataclass(frozen=True, slots=True)
class NoteImportCandidate:
    """A note plus the card/tag data the importer needs for matching."""

    note_id: UUID
    guid: str
    note_type_key: str
    deck_id: UUID
    fields: Mapping[str, str]
    tags: tuple[str, ...]
    importance_tiers: tuple[int | None, ...]
    retentions: tuple[float | None, ...]
    content_hash: str
    revision: int
    created_at: datetime
    note_importance: int | None = None


@dataclass(frozen=True, slots=True)
class NoteStudySummary:
    """Review aggregates for one note across its active cards."""

    reps: int
    # Oldest to newest, at most ``RECENT_GRADE_LIMIT`` entries.
    recent_grades: tuple[int, ...] = ()
    last_grade: int | None = None
    last_grade_day: date | None = None


@dataclass(frozen=True, slots=True)
class NoteGuidEntry:
    guid: str
    note_id: UUID
    note_type_id: UUID
    note_type_key: str
    deleted_at: datetime | None


@dataclass(frozen=True, slots=True)
class TagSummary:
    name: str
    note_count: int


@dataclass(frozen=True, slots=True)
class CardFlagBulkResult:
    """A bulk flag write plus each card's flag before the write."""

    cards: int
    changes: tuple[tuple[UUID, int], ...]


@dataclass(frozen=True, slots=True)
class NoteDeckBulkResult:
    """A bulk deck move plus each moved note's previous deck."""

    notes: int
    changes: tuple[tuple[UUID, UUID], ...]


@dataclass(frozen=True, slots=True)
class NoteTagsBulkResult:
    """A bulk tag add plus the canonical tags each changed note gained."""

    notes: int
    changes: tuple[tuple[UUID, tuple[str, ...]], ...]


@dataclass(frozen=True, slots=True)
class ImportanceLabel:
    """One global importance tier label and its ordering value.

    ``tier`` is the stored integer 1-3 (a/b/c); ``value_tenths`` is the global
    ordering value in tenths (1-99, displayed as 0.1-9.9).
    """

    tier: int
    label: str
    value_tenths: int

    def __post_init__(self) -> None:
        if not 1 <= self.tier <= 3:
            raise ValueError(
                f"importance tier must be between 1 and 3, got {self.tier}"
            )
        if not self.label.strip():
            raise ValueError("importance label must not be empty")
        if len(self.label) > 40:
            raise ValueError("importance label must be at most 40 characters")
        if not 1 <= self.value_tenths <= 99:
            raise ValueError(
                "importance value must be between 1 and 99 tenths, "
                f"got {self.value_tenths}"
            )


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
class PresetOptimization:
    """One recorded FSRS parameter optimization for a preset."""

    id: UUID
    user_id: UserId
    preset_id: UUID
    preset_version_before: int
    preset_version_after: int
    review_count: int
    card_count: int
    duration_ms: int
    parameters: tuple[float, ...]
    previous_parameters: tuple[float, ...]
    created_at: datetime

    def __post_init__(self) -> None:
        if len(self.parameters) != 21 or len(self.previous_parameters) != 21:
            raise ValueError("optimization records must hold 21 FSRS-6 parameters")
        if self.review_count < 0 or self.card_count < 0 or self.duration_ms < 0:
            raise ValueError("optimization counts must be non-negative")
        if self.preset_version_before < 0 or self.preset_version_after < 0:
            raise ValueError("optimization preset versions must be non-negative")


PresetOptimizationState = Literal["insufficient", "due", "waiting"]
LeechAction = Literal["tag", "suspend"]
AutoAdvanceQuestionAction = Literal["show_answer", "show_reminder"]
AutoAdvanceAnswerAction = Literal[
    "answer_again", "answer_hard", "answer_good", "show_reminder"
]
NewGatherOrder = Literal[
    "deck",
    "deck_random_notes",
    "ascending_position",
    "descending_position",
    "random_notes",
    "random_cards",
]
NewSortOrder = Literal[
    "card_type_order",
    "order_gathered",
    "card_type_random",
    "random_note_card_type",
    "random",
]
NewReviewOrder = Literal["mix", "before", "after"]
ReviewSortOrder = Literal[
    "due_random",
    "due_deck",
    "deck_due",
    "ascending_intervals",
    "descending_intervals",
    "easy_first",
    "difficult_first",
    "ascending_retrievability",
    "descending_retrievability",
    "random",
    "order_added",
    "latest_added",
]


@dataclass(frozen=True, slots=True)
class PresetOptions:
    user_id: UserId
    preset_id: UUID
    version: int
    leech_threshold: int
    leech_action: LeechAction
    max_answer_seconds: int
    show_timer: bool
    stop_timer_on_answer: bool
    auto_advance_question_seconds: float
    auto_advance_answer_seconds: float
    auto_advance_question_action: AutoAdvanceQuestionAction
    auto_advance_answer_action: AutoAdvanceAnswerAction
    new_gather_order: NewGatherOrder
    new_sort_order: NewSortOrder
    new_review_order: NewReviewOrder
    interday_order: NewReviewOrder
    review_sort_order: ReviewSortOrder
    bury_new_siblings: bool
    bury_review_siblings: bool
    bury_interday_learning_siblings: bool
    new_cards_ignore_review_limit: bool
    limits_start_from_top: bool
    reschedule_on_change: bool
    updated_at: datetime

    @classmethod
    def defaults(cls, user_id: UserId, preset_id: UUID, now: datetime) -> PresetOptions:
        return cls(
            user_id=user_id,
            preset_id=preset_id,
            version=0,
            leech_threshold=8,
            leech_action="tag",
            max_answer_seconds=60,
            show_timer=False,
            stop_timer_on_answer=True,
            auto_advance_question_seconds=0.0,
            auto_advance_answer_seconds=0.0,
            auto_advance_question_action="show_answer",
            auto_advance_answer_action="answer_good",
            new_gather_order="random_notes",
            new_sort_order="order_gathered",
            new_review_order="after",
            interday_order="before",
            review_sort_order="due_random",
            bury_new_siblings=False,
            bury_review_siblings=False,
            bury_interday_learning_siblings=False,
            new_cards_ignore_review_limit=True,
            limits_start_from_top=False,
            reschedule_on_change=False,
            updated_at=now,
        )

    def __post_init__(self) -> None:
        if self.version < 0:
            raise ValueError("preset option version must be non-negative")
        if not 0 <= self.leech_threshold <= 100:
            raise ValueError("leech threshold must be between 0 and 100")
        if self.max_answer_seconds < 0:
            raise ValueError("max answer seconds must be non-negative")
        if (
            self.auto_advance_question_seconds < 0
            or self.auto_advance_answer_seconds < 0
        ):
            raise ValueError("auto advance seconds must be non-negative")


@dataclass(frozen=True, slots=True)
class PresetOptimizationStatus:
    preset_id: UUID
    review_count: int
    card_count: int
    state: PresetOptimizationState
    recommended: bool
    last_optimized_at: datetime | None = None
    last_review_count: int | None = None


@dataclass(frozen=True, slots=True)
class PresetOptimizationOutcome:
    """Result of one optimize attempt, including a skip reason."""

    preset_id: UUID
    status: Literal["optimized", "skipped"]
    review_count: int
    card_count: int
    reason: str | None = None
    optimization: PresetOptimization | None = None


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
    # A Browser search expression (the same grammar as the Browser panel),
    # intersected with the other selectors. Tag scopes use this rather than
    # ``tag`` so a parent tag also selects its descendants.
    query: str | None = None
    # A derived RSD scope beside the query, never part of the grammar.
    rsd: RsdCondition | None = None


@dataclass(frozen=True, slots=True)
class PresetRescheduleScope:
    """The preset's version, switch, and reschedule preview counts."""

    preset_id: UUID
    preset_version: int
    reschedule_on_change: bool
    counts: PresetRescheduleCounts


@dataclass(frozen=True, slots=True)
class CardContext:
    card_id: CardId
    deck_id: UUID
    deck_retention_override: float | None


@dataclass(frozen=True, slots=True)
class PresetRescheduleCounts:
    """The preset reschedule preview, split into disjoint categories."""

    active_review: int
    new: int
    learning: int
    suspended: int
    buried: int
    inactive: int
    review_scope: int = 0

    @property
    def total(self) -> int:
        return (
            self.active_review
            + self.new
            + self.learning
            + self.suspended
            + self.buried
            + self.inactive
        )


@dataclass(frozen=True, slots=True)
class CardOptionContent:
    option_id: UUID
    text: str
    is_correct: bool


@dataclass(frozen=True, slots=True)
class TemplateSegment:
    """One piece of a rendered card template.

    ``text`` segments carry rendered text; ``choices`` and ``correct_answers``
    are virtual markers the client fills from the served presentation. ``hint``
    segments carry the collapsed hint content, and ``type`` segments carry the
    expected typed answer plus its ``nc``/``ci`` modifiers.
    """

    kind: str
    text: str = ""
    modifiers: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class OcclusionShapeContent:
    shape_id: str
    group_id: str
    kind: str
    points: tuple[tuple[float, float], ...]
    text: str | None = None
    angle: float = 0.0
    fill: str | None = None
    font_size: float | None = None


@dataclass(frozen=True, slots=True)
class OcclusionContent:
    """The structured payload the workbench renders as an image with masks."""

    image: str
    media_id: str
    image_alt: str
    mode: str
    target_group: str
    shapes: tuple[OcclusionShapeContent, ...]
    header: str = ""
    back_extra: str = ""
    mask_color: str = "#ffeba2"
    mask_opacity: float = 1.0


@dataclass(frozen=True, slots=True)
class CardContent:
    card_id: CardId
    card_definition_id: UUID
    note_id: UUID
    note_type: str
    note_type_name: str
    template: str
    template_name: str
    ordinal: int
    question: str
    answer: str
    options: tuple[CardOptionContent, ...] = ()
    kind: str = "basic"
    answer_mode: str | None = None
    typed_answer: str | None = None
    answer_only: str | None = None
    allows_multiple_correct: bool = False
    multiple_correct_answers: bool = False
    css: str = ""
    front_segments: tuple[TemplateSegment, ...] = ()
    answer_segments: tuple[TemplateSegment, ...] = ()
    occlusion: OcclusionContent | None = None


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
    importance_tier: int | None = None
    retention_override: float | None = None
    # CSV imports require the a./b. choice prefix and the (c) correct format;
    # the editor sends already-normalized fields.
    strict_choices: bool = False
    # Imports carry a stable external identity; editor-created notes omit it and
    # receive a generated one.
    guid: str | None = None


@dataclass(frozen=True, slots=True)
class NoteIndexDocument:
    """The text and identity the retrieval index needs for one note."""

    note_id: UUID
    note_type_key: str
    deck_id: UUID
    # Every stored field; used for previews and hit payloads.
    fields: Mapping[str, str]
    # Fields embedded for retrieval; excludes fields marked exclude_from_search.
    index_fields: Mapping[str, str]
    tags: tuple[str, ...]
    content_hash: str


@dataclass(frozen=True, slots=True)
class NoteProposalPreview:
    """A validated note draft, before any row is written."""

    note_type_id: UUID
    note_type_key: str
    deck_id: UUID
    fields: Mapping[str, str]
    tags: tuple[str, ...]
    content_hash: str
    card_count: int
    duplicate_note_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class UpdateNoteCommand:
    note_type_key: str | None = None
    fields: Mapping[str, str] | None = None
    options: tuple[NoteOptionInput, ...] | None = None
    tags: tuple[str, ...] | None = None
    deck_id: UUID | None = None
    importance_tier: int | None = None
    # Distinguishes "leave the note tier unchanged" from "clear it to Inherit":
    # the API cannot tell an absent field from an explicit null by value alone.
    change_importance: bool = False
    retention_override: float | None = None
    change_retention: bool = False


@dataclass(frozen=True, slots=True)
class BrowserImportance:
    """One card type's importance in a note-level importance tooltip."""

    template_name: str
    ordinal: int
    tier: int
    value_tenths: int
    label: str


@dataclass(frozen=True, slots=True)
class BrowserRecord:
    """One card row read from storage before search filtering and sorting."""

    card_id: UUID
    card_definition_id: UUID
    note_id: UUID
    guid: str
    note_type_id: UUID
    deck_id: UUID
    template_key: str
    template_name: str
    template_ordinal: int
    fields: Mapping[str, str]
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    last_review: datetime | None
    importance: int
    importance_source: str
    flag: int
    suspended: bool
    burial_until: str | None
    created_at: datetime
    updated_at: datetime
    tags: tuple[str, ...]
    note_type_name: str = ""
    retention: float = 0.9
    interval_days: float | None = None
    first_review: datetime | None = None
    first_review_day: date | None = None
    last_review_day: date | None = None
    review_count: int = 0
    duration_total_ms: int = 0
    duration_count: int = 0
    importance_avg: float = 3.0
    importance_breakdown: tuple[BrowserImportance, ...] = ()
    importance_value_tenths: int = 20
    importance_label: str = "Testable"
    postponed_count: int = 0


@dataclass(frozen=True, slots=True)
class BrowserRow:
    """A fully described browser row: content, scheduling, and app metadata."""

    card_id: UUID
    card_definition_id: UUID
    note_id: UUID
    guid: str
    note_type: str
    note_type_name: str
    template: str
    template_name: str
    template_ordinal: int
    deck_id: UUID
    deck_path: str
    fields: Mapping[str, str]
    field_names: tuple[str, ...]
    searchable_field_names: tuple[str, ...]
    sort_field_name: str
    sort_field: str
    answer: str
    tags: tuple[str, ...]
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    importance: int
    flag: int
    suspended: bool
    buried: bool
    marked: bool
    created_at: datetime
    updated_at: datetime
    last_review: datetime | None
    due_day: date
    created_day: date
    updated_day: date
    last_review_day: date | None
    retention: float = 0.9
    interval_days: float | None = None
    first_review: datetime | None = None
    first_review_day: date | None = None
    review_count: int = 0
    postponed_count: int = 0
    importance_source: str = "default"
    importance_average: float = 3.0
    importance_breakdown: tuple[BrowserImportance, ...] = ()
    importance_value_tenths: int = 20
    importance_label: str = "Testable"
    time_average_seconds: float | None = None
    retrievability: float | None = None
    rsd: float | None = None
    days_until_due: int = 0


class StatisticsCardSource(NamedTuple):
    """Narrow projection of a card for statistics reads.

    Statistics never needs note text, tags, note-type metadata, or importance;
    selecting only these columns avoids decoding them for every card. A tuple
    type is used because a cold build constructs one per card in the library.
    """

    card_id: UUID
    note_id: UUID
    deck_id: UUID
    state: int
    due: datetime
    stability: float | None
    difficulty: float | None
    last_review: datetime | None
    created_at: datetime
    burial_until: str | None
    suspended: bool


class StatisticsCard(NamedTuple):
    """A statistics card with its study-day values resolved."""

    card_id: UUID
    note_id: UUID
    deck_id: UUID
    state: int
    due: datetime
    due_day: date
    stability: float | None
    difficulty: float | None
    last_review: datetime | None
    created_day: date
    suspended: bool
    buried: bool


@dataclass(frozen=True, slots=True)
class BrowserPage:
    total: int
    offset: int
    limit: int
    items: tuple[BrowserRow, ...]


@dataclass(frozen=True, slots=True)
class BrowserCounts:
    """Card totals for the browser's filter sidebar, matching its queries."""

    flags: Mapping[int, int]
    states: Mapping[str, int]
    today: Mapping[str, int]
    decks: Mapping[str, int]
    note_types: Mapping[str, int]


@dataclass(frozen=True, slots=True)
class BrowserSearchContext:
    """Everything the SQL compiler needs beyond the parsed expression."""

    user_id: UserId
    now: datetime
    today: date
    calendar: StudyCalendar | None
    note_types: Mapping[UUID, NoteType]
    deck_paths: Mapping[UUID, str]
    case_sensitive: bool = False


@dataclass(frozen=True, slots=True)
class BrowserSearchPage:
    total: int
    records: tuple[BrowserRecord, ...]


@dataclass(frozen=True, slots=True)
class BrowserAggregateCounts:
    """Raw grouped totals returned before deck paths and type names are joined."""

    flags: Mapping[int, int]
    states: Mapping[str, int]
    today: Mapping[str, int]
    decks: Mapping[UUID, int]
    note_types: Mapping[UUID, int]
