"""Pydantic request/response schemas for the content API."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .models import NoteType
from .rsd import RsdCondition
from .suggestion_settings import (
    MAX_MAX_DECKS,
    MAX_MAX_TAGS,
    MAX_SIMILARITY,
    MIN_MAX_DECKS,
    MIN_MAX_TAGS,
    MIN_SIMILARITY,
)

ImportanceTier = Literal["a", "b", "c"]
ImportanceSource = Literal["card", "note", "default"]


def _validate_one_decimal(value: float) -> float:
    if abs(value * 10 - round(value * 10)) > 1e-6:
        raise ValueError("importance value must have at most one decimal place")
    return value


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
    importance_tier: ImportanceTier | None = None
    retention_override: float | None = Field(default=None, ge=0.80, le=0.97)


class NoteUpdateSchema(BaseModel):
    note_type: str | None = Field(default=None, min_length=1, max_length=40)
    fields: dict[str, str] | None = None
    options: list[OptionInputSchema] | None = None
    tags: list[str] | None = None
    deck_id: UUID | None = None
    importance_tier: ImportanceTier | None = None
    # True applies ``importance_tier`` (including null, which clears it);
    # false leaves the note's tier unchanged.
    change_importance: bool = False
    retention_override: float | None = Field(default=None, ge=0.80, le=0.97)


class DeckCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    preset_id: UUID
    parent_id: UUID | None = None
    retention_override: float | None = Field(default=None, gt=0, lt=1)
    branch_importance: float = Field(default=5.0, ge=1.0, le=9.9)
    new_per_day: int | None = Field(default=None, ge=0)
    reviews_per_day: int | None = Field(default=None, ge=0)
    position: int | None = Field(default=None, ge=0)

    @field_validator("branch_importance")
    @classmethod
    def _branch_importance_has_one_decimal(cls, value: float) -> float:
        return _validate_one_decimal(value)


class DeckUpdateSchema(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    preset_id: UUID | None = None
    parent_id: UUID | None = None
    retention_override: float | None = Field(default=None, gt=0, lt=1)
    branch_importance: float | None = Field(default=None, ge=1.0, le=9.9)
    new_per_day: int | None = Field(default=None, ge=0)
    reviews_per_day: int | None = Field(default=None, ge=0)
    position: int | None = Field(default=None, ge=0)

    @field_validator("branch_importance")
    @classmethod
    def _branch_importance_has_one_decimal(
        cls,
        value: float | None,
    ) -> float | None:
        return None if value is None else _validate_one_decimal(value)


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


class SuggestionSettingsOut(BaseModel):
    max_tags: int
    tag_min_similarity: float
    max_decks: int
    deck_min_similarity: float


class SuggestionSettingsUpdateSchema(BaseModel):
    max_tags: int | None = Field(
        default=None, ge=MIN_MAX_TAGS, le=MAX_MAX_TAGS
    )
    tag_min_similarity: float | None = Field(
        default=None, ge=MIN_SIMILARITY, le=MAX_SIMILARITY
    )
    max_decks: int | None = Field(
        default=None, ge=MIN_MAX_DECKS, le=MAX_MAX_DECKS
    )
    deck_min_similarity: float | None = Field(
        default=None, ge=MIN_SIMILARITY, le=MAX_SIMILARITY
    )


class BrowserSettingsOut(BaseModel):
    editor_open: bool


class BrowserSettingsUpdateSchema(BaseModel):
    editor_open: bool | None = None


class SettingsUpdateSchema(BaseModel):
    version: int = Field(ge=0)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    day_start_hour: int | None = Field(default=None, ge=0, le=23)
    default_preset_id: UUID | None = None
    retention_options: list[float] | None = None
    rating_keys: dict[int, str] | None = None
    suggestions: SuggestionSettingsUpdateSchema | None = None
    browser: BrowserSettingsUpdateSchema | None = None


class ImportanceLabelSchema(BaseModel):
    tier: ImportanceTier
    label: str = Field(min_length=1, max_length=40)
    value: float = Field(ge=1.0, le=9.9)

    @field_validator("value")
    @classmethod
    def _value_has_one_decimal(cls, value: float) -> float:
        return _validate_one_decimal(value)

    @field_validator("label")
    @classmethod
    def _label_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("importance label must not be blank")
        return value


class ImportanceLabelsUpdateSchema(BaseModel):
    labels: list[ImportanceLabelSchema]


class ImportanceUpdateSchema(BaseModel):
    """Set an explicit tier, or send ``null`` to clear the override."""

    tier: ImportanceTier | None


class NoteImportanceBulkUpdateSchema(BaseModel):
    """Apply one tier to many notes; ``null`` clears the note overrides."""

    note_ids: list[UUID] = Field(min_length=1, max_length=500)
    tier: ImportanceTier | None


class CardImportanceBulkUpdateSchema(BaseModel):
    """Apply one tier to many cards; ``null`` clears the card overrides."""

    card_ids: list[UUID] = Field(min_length=1, max_length=500)
    tier: ImportanceTier | None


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
    description: str | None
    font_name: str | None
    font_size: int | None
    html_editor: bool
    rtl: bool
    collapsed: bool
    exclude_from_search: bool
    sort_field: bool


class NoteTypeFieldEditSchema(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    original_name: str | None = Field(default=None, max_length=50)
    description: str | None = Field(default=None, max_length=2000)
    font_name: str | None = Field(default=None, max_length=100)
    font_size: int | None = Field(default=None, ge=6, le=72)
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


class NoteTypeFieldsUpdateSchema(BaseModel):
    fields: list[NoteTypeFieldEditSchema] = Field(min_length=1, max_length=100)
    sort_field_index: int = Field(default=0, ge=0)


class NoteTypeTemplateEditSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    original_key: str | None = Field(default=None, max_length=50)
    question: str | None = Field(default=None, max_length=10000)
    answer: str | None = Field(default=None, max_length=10000)
    requires_field: str | None = Field(default=None, max_length=50)
    answer_mode: Literal["typed"] | None = None
    css: str | None = Field(default=None, max_length=20000)


class NoteTypeTemplatesUpdateSchema(BaseModel):
    templates: list[NoteTypeTemplateEditSchema] = Field(min_length=1, max_length=50)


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
    kind: str
    is_builtin: bool
    note_count: int
    latex_header: str | None
    latex_footer: str | None
    latex_svg: bool
    allows_multiple_correct: bool = False
    quick_add: bool = False
    fields: list[NoteTypeFieldOut]
    templates: list[CardTemplateOut]


class NoteTypeDefaultOut(BaseModel):
    note_type_id: UUID
    key: str
    name: str
    current_name: str
    hidden: bool
    modified: bool
    note_count: int


class NoteTypeCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    clone_from: str = Field(min_length=1, max_length=40)
    reuse_reserved_name: bool = False

class NoteTypeUpdateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    reuse_reserved_name: bool = False


class NoteTypeOptionsUpdateSchema(BaseModel):
    latex_header: str | None = None
    latex_footer: str | None = None
    latex_svg: bool = False
    allows_multiple_correct: bool | None = None
    quick_add: bool | None = None


class DeckOut(BaseModel):
    deck_id: UUID
    parent_id: UUID | None
    name: str
    preset_id: UUID
    retention_override: float | None
    branch_importance: float
    new_per_day: int | None
    reviews_per_day: int | None
    position: int
    created_at: datetime
    updated_at: datetime


class DailyLimitScopeOut(BaseModel):
    new_per_day: int | None
    reviews_per_day: int | None


class DeckDailyLimitsOut(BaseModel):
    deck_id: UUID
    study_day: date
    new_per_day: int
    reviews_per_day: int
    new_source: Literal["today", "deck", "preset"]
    reviews_source: Literal["today", "deck", "preset"]
    today: DailyLimitScopeOut
    deck: DailyLimitScopeOut
    preset: DailyLimitScopeOut


class DeckTodayLimitsUpdateSchema(BaseModel):
    new_per_day: int | None = Field(default=None, ge=0)
    reviews_per_day: int | None = Field(default=None, ge=0)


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
    importance_tier: ImportanceTier
    importance_source: ImportanceSource
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    retention_override: float | None


class NoteOut(BaseModel):
    note_id: UUID
    guid: str
    content_hash: str
    revision: int
    note_type: str
    deck_id: UUID
    fields: dict[str, str]
    options: list[NoteOptionOut]
    tags: list[str]
    cards: list[CardOut]
    importance_tier: ImportanceTier | None
    retention_override: float | None
    retention_mixed: bool
    created_at: datetime
    updated_at: datetime


class NotePageOut(BaseModel):
    items: list[NoteOut]
    next_cursor: UUID | None


class BrowserImportanceOut(BaseModel):
    template_name: str
    ordinal: int
    importance_tier: ImportanceTier
    importance_value: float
    importance_label: str


class BrowserRowOut(BaseModel):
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
    fields: dict[str, str]
    field_names: list[str]
    sort_field_name: str
    sort_field: str
    answer: str
    tags: list[str]
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    importance_tier: ImportanceTier
    importance_source: ImportanceSource
    importance_value: float
    importance_label: str
    flag: int
    suspended: bool
    buried: bool
    marked: bool
    created_at: datetime
    updated_at: datetime
    created_day: date
    updated_day: date
    last_review: datetime | None
    retention: float
    interval_days: float | None
    first_review: datetime | None
    first_review_day: date | None
    last_review_day: date | None
    review_count: int
    postponed_count: int
    importance_average: float
    importance_breakdown: list[BrowserImportanceOut]
    time_average_seconds: float | None
    retrievability: float | None
    rsd: float | None = None
    due_day: date
    days_until_due: int


class BrowserPageOut(BaseModel):
    total: int
    offset: int
    limit: int
    items: list[BrowserRowOut]


class DuplicateNoteOut(BaseModel):
    note_id: UUID
    guid: str
    deck_id: UUID
    value: str
    preview: str
    card_count: int
    created_at: datetime
    tags: list[str]
    reps: int
    recent_grades: list[int]
    last_grade: int | None
    last_grade_day: date | None


class DuplicateGroupOut(BaseModel):
    value: str
    display_value: str
    note_count: int
    notes: list[DuplicateNoteOut]


class DuplicateScanOut(BaseModel):
    scanned: int
    group_count: int
    duplicate_note_count: int
    truncated: bool
    groups: list[DuplicateGroupOut]


class RsdScopeSchema(BaseModel):
    """The optional RSD condition carried by session and export scopes."""

    target_date: date
    min: float | None = Field(default=None, ge=0, le=1)
    max: float | None = Field(default=None, ge=0, le=1)
    mode: Literal["include", "exclude"] = "include"

    @model_validator(mode="after")
    def _require_bound(self) -> RsdScopeSchema:
        if self.min is None and self.max is None:
            raise ValueError("RSD requires at least one bound.")
        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("RSD minimum must not exceed the maximum.")
        return self

    def to_condition(self) -> RsdCondition:
        return RsdCondition(
            target_day=self.target_date,
            min_fraction=self.min,
            max_fraction=self.max,
            mode=self.mode,
        )


class BrowserCountsOut(BaseModel):
    flags: dict[int, int]
    states: dict[str, int]
    today: dict[str, int]
    decks: dict[str, int]
    note_types: dict[str, int]


class ImportanceOut(BaseModel):
    tier: ImportanceTier
    source: ImportanceSource
    value: float
    label: str


class CardImportanceOut(ImportanceOut):
    card_id: UUID


class NoteImportanceOut(ImportanceOut):
    note_id: UUID


class CardSuspensionOut(BaseModel):
    card_id: UUID
    suspended: bool


class CardRetentionOut(BaseModel):
    card_id: UUID
    retention: float
    source: str


class CardRetentionUpdateSchema(BaseModel):
    retention: float | None = Field(default=None, ge=0.80, le=0.97)


class CardFlagOut(BaseModel):
    card_id: UUID
    flag: int


class CardFlagUpdateSchema(BaseModel):
    flag: int = Field(ge=0, le=7)


class CardFlagBulkUpdateSchema(BaseModel):
    card_ids: list[UUID] = Field(min_length=1, max_length=500)
    flag: int = Field(ge=0, le=7)


class CardFlagRestoreItemSchema(BaseModel):
    card_id: UUID
    flag: int = Field(ge=0, le=7)


class CardFlagRestoreSchema(BaseModel):
    items: list[CardFlagRestoreItemSchema] = Field(min_length=1, max_length=500)


class NoteDeckBulkUpdateSchema(BaseModel):
    note_ids: list[UUID] = Field(min_length=1, max_length=500)
    deck_id: UUID


class NoteDeckRestoreItemSchema(BaseModel):
    note_id: UUID
    deck_id: UUID


class NoteDeckRestoreSchema(BaseModel):
    items: list[NoteDeckRestoreItemSchema] = Field(min_length=1, max_length=500)


class NoteTagsBulkUpdateSchema(BaseModel):
    note_ids: list[UUID] = Field(min_length=1, max_length=500)
    tags: list[str] = Field(min_length=1, max_length=32)


class NoteTagsRemoveItemSchema(BaseModel):
    note_id: UUID
    tags: list[str] = Field(min_length=1, max_length=32)


class NoteTagsRemoveSchema(BaseModel):
    items: list[NoteTagsRemoveItemSchema] = Field(min_length=1, max_length=500)


class CardFlagChangeOut(BaseModel):
    card_id: UUID
    previous_flag: int


class CardBulkFlagOut(BaseModel):
    cards: int
    changes: list[CardFlagChangeOut]


class NoteDeckChangeOut(BaseModel):
    note_id: UUID
    previous_deck_id: UUID


class NoteBulkDeckOut(BaseModel):
    notes: int
    changes: list[NoteDeckChangeOut]


class NoteTagsChangeOut(BaseModel):
    note_id: UUID
    added: list[str]


class NoteBulkTagsOut(BaseModel):
    notes: int
    changes: list[NoteTagsChangeOut]


class CardBulkUpdateOut(BaseModel):
    cards: int


class NoteBulkUpdateOut(BaseModel):
    notes: int


class CardBurialOut(BaseModel):
    card_id: UUID
    buried: bool
    until_day: str | None


class CardRescheduleSchema(BaseModel):
    days: int | None = Field(default=None, ge=0)
    date: str | None = None


class SkipCardSchema(BaseModel):
    count: int = Field(ge=1, le=1000)


class CardRescheduleOut(BaseModel):
    due: datetime
    outcome: Literal["postponed", "advanced", "unchanged"]
    postponed_count: int


class CardRescheduleContextOut(BaseModel):
    today: date
    due_day: date
    days_until_due: int
    state: int
    importance_tier: ImportanceTier


class NoteMarkedUpdateSchema(BaseModel):
    marked: bool


class NoteTagsOut(BaseModel):
    note_id: UUID
    tags: list[str]


class ImportanceLabelOut(BaseModel):
    tier: ImportanceTier
    label: str
    value: float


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


class PresetOptionsOut(BaseModel):
    preset_id: UUID
    version: int
    leech_threshold: int
    leech_action: Literal["tag", "suspend"]
    max_answer_seconds: int
    show_timer: bool
    stop_timer_on_answer: bool
    auto_advance_question_seconds: float
    auto_advance_answer_seconds: float
    auto_advance_question_action: Literal["show_answer", "show_reminder"]
    auto_advance_answer_action: Literal[
        "answer_again",
        "answer_hard",
        "answer_good",
        "show_reminder",
    ]
    new_gather_order: Literal[
        "deck",
        "deck_random_notes",
        "ascending_position",
        "descending_position",
        "random_notes",
        "random_cards",
    ]
    new_sort_order: Literal[
        "card_type_order",
        "order_gathered",
        "card_type_random",
        "random_note_card_type",
        "random",
    ]
    new_review_order: Literal["mix", "before", "after"]
    interday_order: Literal["mix", "before", "after"]
    review_sort_order: Literal[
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
    bury_new_siblings: bool
    bury_review_siblings: bool
    bury_interday_learning_siblings: bool
    new_cards_ignore_review_limit: bool
    limits_start_from_top: bool
    reschedule_on_change: bool
    updated_at: datetime


class PresetOptionsUpdateSchema(BaseModel):
    version: int = Field(ge=0)
    leech_threshold: int | None = Field(default=None, ge=0, le=100)
    leech_action: Literal["tag", "suspend"] | None = None
    max_answer_seconds: int | None = Field(default=None, ge=0)
    show_timer: bool | None = None
    stop_timer_on_answer: bool | None = None
    auto_advance_question_seconds: float | None = Field(default=None, ge=0)
    auto_advance_answer_seconds: float | None = Field(default=None, ge=0)
    auto_advance_question_action: Literal["show_answer", "show_reminder"] | None = None
    auto_advance_answer_action: (
        Literal["answer_again", "answer_hard", "answer_good", "show_reminder"] | None
    ) = None
    new_gather_order: (
        Literal[
            "deck",
            "deck_random_notes",
            "ascending_position",
            "descending_position",
            "random_notes",
            "random_cards",
        ]
        | None
    ) = None
    new_sort_order: (
        Literal[
            "card_type_order",
            "order_gathered",
            "card_type_random",
            "random_note_card_type",
            "random",
        ]
        | None
    ) = None
    new_review_order: Literal["mix", "before", "after"] | None = None
    interday_order: Literal["mix", "before", "after"] | None = None
    review_sort_order: (
        Literal[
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
        | None
    ) = None
    bury_new_siblings: bool | None = None
    bury_review_siblings: bool | None = None
    bury_interday_learning_siblings: bool | None = None
    new_cards_ignore_review_limit: bool | None = None
    limits_start_from_top: bool | None = None
    reschedule_on_change: bool | None = None


class PresetOptimizationOut(BaseModel):
    optimization_id: UUID
    preset_id: UUID
    preset_version_before: int
    preset_version_after: int
    review_count: int
    card_count: int
    duration_ms: int
    parameters: list[float]
    previous_parameters: list[float]
    optimized_at: datetime


class PresetOptimizationStatusOut(BaseModel):
    preset_id: UUID
    review_count: int
    card_count: int
    state: Literal["insufficient", "due", "waiting"]
    recommended: bool
    last_optimized_at: datetime | None
    last_review_count: int | None


class PresetOptimizeResultOut(BaseModel):
    preset_id: UUID
    status: Literal["optimized", "skipped"]
    review_count: int
    card_count: int
    reason: str | None = None
    optimization: PresetOptimizationOut | None = None
    preset: PresetOut | None = None


class SettingsOut(BaseModel):
    timezone: str
    day_start_hour: int
    default_preset_id: UUID | None
    retention_options: list[float]
    rating_keys: dict[int, str]
    suggestions: SuggestionSettingsOut
    browser: BrowserSettingsOut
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


def note_type_out(note_type: NoteType, note_count: int = 0) -> NoteTypeOut:
    """Map a domain note type to its API response, including derived flags."""
    return NoteTypeOut(
        note_type_id=note_type.id,
        key=note_type.key,
        name=note_type.name,
        kind=note_type.kind,
        is_builtin=note_type.is_builtin,
        note_count=note_count,
        latex_header=note_type.latex_header,
        latex_footer=note_type.latex_footer,
        latex_svg=note_type.latex_svg,
        allows_multiple_correct=note_type.allows_multiple_correct,
        quick_add=note_type.quick_add,
        fields=[
            NoteTypeFieldOut(
                name=field.name,
                field_type=field.field_type,
                required=field.required,
                ordinal=field.ordinal,
                description=field.description,
                font_name=field.font_name,
                font_size=field.font_size,
                html_editor=field.html_editor,
                rtl=field.rtl,
                collapsed=field.collapsed,
                exclude_from_search=field.exclude_from_search,
                sort_field=field.ordinal == note_type.sort_field_ordinal,
            )
            for field in note_type.fields
        ],
        templates=[
            CardTemplateOut(
                template_id=template.id,
                key=template.key,
                name=template.name,
                ordinal=template.ordinal,
                render=dict(template.render),
            )
            for template in note_type.templates
        ],
    )
