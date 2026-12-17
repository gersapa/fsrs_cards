"""Ports the content module uses.

SQLAlchemy adapters live under ``infrastructure/content``. The unit of work
exposes content repositories and the fsrs_core repositories over the same
transaction, so ``create_note`` can persist authored content and its FSRS cards
atomically.
"""

from __future__ import annotations

from collections.abc import Collection, Iterator, Mapping, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, Protocol, Self
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)

from .browser_settings import BrowserSettings
from .daily_limits import DeckTodayLimits
from .models import (
    BrowserAggregateCounts,
    BrowserRecord,
    BrowserSearchContext,
    BrowserSearchPage,
    BuiltinNoteTypeState,
    CardDefinition,
    CardTemplate,
    Deck,
    Group,
    ImportanceLabel,
    Note,
    NoteGuidEntry,
    NoteImportCandidate,
    NoteOption,
    NoteReference,
    NoteStudySummary,
    NoteType,
    NoteTypeField,
    PresetOptimization,
    PresetOptions,
    PresetRescheduleCounts,
    StatisticsCardSource,
    TagSummary,
    WeightProfile,
)
from .suggestion_settings import SuggestionSettings

Cursor = tuple[datetime, UUID]


class NoteTypeRepository(Protocol):
    def list_for_user(
        self,
        user_id: UserId,
        *,
        include_hidden: bool = False,
    ) -> Sequence[NoteType]: ...

    def get(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        include_hidden: bool = False,
    ) -> NoteType | None: ...

    def get_by_key(
        self,
        user_id: UserId,
        key: str,
        *,
        include_hidden: bool = False,
    ) -> NoteType | None: ...

    def rebuild_template_name_folds(self, user_id: UserId) -> None: ...

    def count_notes(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> int: ...

    def replace_fields(
        self,
        note_type_id: UUID,
        fields: Sequence[NoteTypeField],
    ) -> None: ...

    def update_template(
        self,
        template_id: UUID,
        *,
        name: str | None = None,
        render: Mapping[str, Any] | None = None,
    ) -> None: ...

    def add_template(
        self,
        note_type_id: UUID,
        template: CardTemplate,
        *,
        ordinal: int,
    ) -> None: ...

    def soft_delete_template(self, template_id: UUID, *, now: datetime) -> None: ...

    def reorder_templates(
        self,
        note_type_id: UUID,
        ordered_ids: Sequence[UUID],
    ) -> None: ...

    def add(self, note_type: NoteType, *, now: datetime) -> None: ...

    def save(
        self,
        user_id: UserId,
        note_type: NoteType,
        *,
        now: datetime,
    ) -> None: ...

    def hide(self, user_id: UserId, note_type_id: UUID, *, now: datetime) -> None: ...

    def list_builtin_states(
        self,
        user_id: UserId,
    ) -> Sequence[BuiltinNoteTypeState]: ...

    def restore_prefs(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        name: str | None,
        now: datetime,
    ) -> None: ...

    def delete(self, note_type_id: UUID) -> None: ...


class DeckRepository(Protocol):
    def get(self, user_id: UserId, deck_id: UUID) -> Deck | None: ...

    def list_for_user(
        self,
        user_id: UserId,
        *,
        include_deleted: bool = False,
    ) -> Sequence[Deck]: ...

    def add(self, user_id: UserId, deck: Deck) -> None: ...

    def save(self, user_id: UserId, deck: Deck) -> None: ...

    def rebuild_paths(self, user_id: UserId) -> None: ...

    def list_ancestors(self, user_id: UserId, deck_id: UUID) -> Sequence[Deck]:
        """The deck and its ancestors, nearest first."""
        ...

    def count_active_children(self, user_id: UserId, deck_id: UUID) -> int: ...

    def max_position(self, user_id: UserId, parent_id: UUID | None) -> int: ...

    def today_limits(
        self,
        user_id: UserId,
        deck_ids: Collection[UUID],
        study_day: StudyDay,
    ) -> Mapping[UUID, DeckTodayLimits]: ...

    def set_today_limits(self, user_id: UserId, limits: DeckTodayLimits) -> None: ...

    def delete_today_limits(
        self,
        user_id: UserId,
        deck_id: UUID,
        study_day: StudyDay,
    ) -> bool: ...


class NoteRepository(Protocol):
    def get(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Note | None: ...

    def get_many(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        *,
        include_deleted: bool = False,
    ) -> Sequence[Note]:
        """Read the existing notes among ``note_ids`` in one statement."""
        ...

    def list_for_user(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None,
        limit: int,
        cursor: Cursor | None = None,
    ) -> Sequence[Note]: ...

    def list_live_fields(self, user_id: UserId) -> Sequence[object]:
        """Raw stored field envelopes for live notes, used by media usage."""
        ...

    def list_all_fields(self, user_id: UserId) -> Sequence[object]:
        """Raw stored field envelopes for every note, including deleted ones."""
        ...

    def list_live_reference_rows(
        self, user_id: UserId
    ) -> Sequence[NoteReference]:
        """Live notes with the projections media usage details need."""
        ...

    def rebuild_search_index(
        self,
        user_id: UserId,
        note_type_id: UUID | None = None,
    ) -> None: ...

    def list_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> Sequence[Note]: ...

    def iter_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        chunk_size: int = 500,
    ) -> Iterator[Sequence[Note]]:
        """Yield the type's notes in note-id order, one bounded chunk at a time."""
        ...

    def save_many(
        self,
        user_id: UserId,
        notes: Sequence[Note],
    ) -> None:
        """Persist several notes with the same per-note projections as ``save``."""
        ...

    def list_import_candidates(
        self,
        user_id: UserId,
        note_type_id: UUID,
        deck_ids: Collection[UUID] | None,
    ) -> Sequence[NoteImportCandidate]: ...

    def list_guid_index(self, user_id: UserId) -> Sequence[NoteGuidEntry]: ...

    def get_by_guid(self, user_id: UserId, guid: str) -> Note | None: ...

    def list_hashes(self, user_id: UserId) -> Mapping[UUID, str]:
        """Every active note's id and canonical content hash."""
        ...

    def list_retrieval_sources(
        self,
        user_id: UserId,
    ) -> Mapping[UUID, tuple[UUID, str]]:
        """Every active note's id, note type id, and canonical content hash."""
        ...

    def find_by_content_hash(
        self,
        user_id: UserId,
        note_type_key: str,
        content_hash: str,
    ) -> Note | None:
        """The oldest active note with this canonical content, if any."""
        ...

    def reassign_note_type(
        self,
        user_id: UserId,
        old_note_type_id: UUID,
        new_note_type_id: UUID,
    ) -> None: ...

    def add(self, user_id: UserId, note: Note) -> None: ...

    def save(self, user_id: UserId, note: Note) -> None: ...

    def save_if_hash(
        self,
        user_id: UserId,
        note: Note,
        expected_hash: str,
    ) -> bool:
        """Update only when the stored content hash still matches."""
        ...


class NoteOptionRepository(Protocol):
    def list_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Sequence[NoteOption]: ...

    def list_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        *,
        include_deleted: bool = False,
    ) -> dict[UUID, Sequence[NoteOption]]:
        """Read the options of several notes in one statement."""
        ...

    def add(self, user_id: UserId, option: NoteOption) -> None: ...

    def save(self, user_id: UserId, option: NoteOption) -> None: ...

    def max_updated_at(self, user_id: UserId, note_id: UUID) -> datetime | None: ...

    def list_texts(
        self,
        user_id: UserId,
        *,
        include_deleted_notes: bool = False,
    ) -> Sequence[tuple[UUID, str]]:
        """The (note_id, text) of non-deleted options for media usage scans."""
        ...


class TagRepository(Protocol):
    def ensure(
        self,
        user_id: UserId,
        names: Sequence[str],
        *,
        now: datetime,
    ) -> Sequence[tuple[str, UUID]]:
        """Return (normalized name, tag id) pairs, creating missing tags."""
        ...

    def set_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        tag_ids: Collection[UUID],
        *,
        replace: bool = True,
        names: Sequence[str] | None = None,
    ) -> None:
        """Replace (or, with ``replace=False``, add to) a note's tags.

        ``names`` lets a caller that just resolved the names skip the lookup.
        """
        ...

    def list_for_note(self, user_id: UserId, note_id: UUID) -> tuple[str, ...]: ...

    def list_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, tuple[str, ...]]:
        """Read the tags of several notes in one statement."""
        ...

    def rebuild_name_folds(self, user_id: UserId) -> None: ...

    def list_pairs_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> tuple[tuple[str, UUID], ...]:
        """The note's tags as stored, with ids, so a caller can keep them as-is."""
        ...

    def list_for_user(self, user_id: UserId) -> Sequence[TagSummary]: ...


class CardDefinitionRepository(Protocol):
    def soft_delete_for_template(
        self,
        user_id: UserId,
        template_id: UUID,
        *,
        now: datetime,
    ) -> None: ...

    def reassign_template(
        self,
        user_id: UserId,
        old_template_id: UUID,
        new_template_id: UUID,
    ) -> None: ...

    def count_for_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> int: ...

    def is_active_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> bool: ...

    def list_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Sequence[CardDefinition]:
        """Card bindings for one note, optionally including soft-deleted ones."""
        ...

    def template_names_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Mapping[UUID, str]:
        """Template name for every template referenced by the note's bindings."""
        ...

    def list_active_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Sequence[CardDefinition]: ...

    def list_active_for_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, tuple[CardDefinition, ...]]:
        """Active card definitions for several notes in one statement."""
        ...

    def save_many(
        self,
        user_id: UserId,
        definitions: Sequence[CardDefinition],
    ) -> None:
        """Persist several definitions with the same effects as ``save``."""
        ...

    def list_active_for_card_ids(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[CardDefinition]: ...

    def list_scope_card_ids(
        self,
        user_id: UserId,
        *,
        deck_ids: Collection[UUID] | None,
        tag: str | None,
        card_ids: Collection[CardId] | None,
        snapshot_members: Collection[CardId] | None,
    ) -> Sequence[CardId]: ...

    def list_review_card_ids_for_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        after: UUID | None,
        limit: int,
    ) -> Sequence[CardId]:
        """Active REVIEW cards scheduled under a preset, in card-id order."""
        ...

    def count_preset_reschedule_scope(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        on_day: str,
    ) -> PresetRescheduleCounts:
        """Disjoint counts of every card carrying the preset."""
        ...

    def card_deck_map(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Mapping[CardId, UUID]: ...

    def deck_state_counts(
        self,
        user_id: UserId,
        *,
        due_before: datetime,
        today: date,
    ) -> Sequence[tuple[UUID, int, int, int, int, int, int]]:
        """Own per-deck (new, due learning/relearning, due review, total,
        mature, young) counts for active cards only. Suspended and buried
        cards are excluded. Due means before the next study-day start;
        ``today`` is the current study day and decides whether a burial is
        still in effect; mature means review stability of at least 21 days."""
        ...

    def get(self, user_id: UserId, definition_id: UUID) -> CardDefinition | None: ...

    def find_active_by_fsrs_card(
        self,
        user_id: UserId,
        card_id: CardId,
    ) -> CardDefinition | None: ...

    def add(self, user_id: UserId, definition: CardDefinition) -> None: ...

    def save(self, user_id: UserId, definition: CardDefinition) -> None: ...


class ImportanceRepository(Protocol):
    """Explicit importance overrides and the global tier labels."""

    def get_card(self, user_id: UserId, card_id: CardId) -> int | None:
        """The explicit card tier, or ``None`` when the card inherits."""
        ...

    def get_many(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> dict[CardId, int]:
        """Explicit card tiers only; absent cards inherit."""
        ...

    def set_card(
        self,
        user_id: UserId,
        card_id: CardId,
        tier: int,
        *,
        now: datetime,
    ) -> None: ...

    def clear_card(self, user_id: UserId, card_id: CardId) -> None: ...

    def get_note(self, user_id: UserId, note_id: UUID) -> int | None: ...

    def set_note(self, user_id: UserId, note_id: UUID, tier: int) -> None: ...

    def clear_note(self, user_id: UserId, note_id: UUID) -> None: ...

    def labels(self, user_id: UserId) -> Sequence[ImportanceLabel]: ...

    def save_labels(
        self,
        user_id: UserId,
        labels: Sequence[ImportanceLabel],
        *,
        now: datetime,
    ) -> None: ...


class GroupRepository(Protocol):
    def get(self, user_id: UserId, group_id: UUID) -> Group | None: ...

    def list_for_user(self, user_id: UserId) -> Sequence[Group]: ...

    def add(self, user_id: UserId, group: Group) -> None: ...

    def save(self, user_id: UserId, group: Group) -> None: ...

    def set_members(
        self,
        user_id: UserId,
        group_id: UUID,
        card_ids: Sequence[CardId],
    ) -> None: ...


class WeightProfileRepository(Protocol):
    def get(self, user_id: UserId, profile_id: UUID) -> WeightProfile | None: ...

    def list_for_user(self, user_id: UserId) -> Sequence[WeightProfile]: ...

    def add(self, user_id: UserId, profile: WeightProfile) -> None: ...

    def save(self, user_id: UserId, profile: WeightProfile) -> None: ...

    def delete(self, user_id: UserId, profile_id: UUID) -> None: ...


class PresetOptimizationRepository(Protocol):
    def latest(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetOptimization | None: ...

    def latest_for_user(self, user_id: UserId) -> Sequence[PresetOptimization]: ...

    def list_for_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> Sequence[PresetOptimization]: ...

    def review_stats(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> tuple[int, int]: ...

    def add(self, user_id: UserId, optimization: PresetOptimization) -> None: ...


class PresetOptionsRepository(Protocol):
    def get(self, user_id: UserId, preset_id: UUID) -> PresetOptions | None: ...

    def add(self, user_id: UserId, options: PresetOptions) -> None: ...

    def save(self, user_id: UserId, options: PresetOptions) -> PresetOptions: ...


class CardSuspensionRepository(Protocol):
    def is_suspended(self, user_id: UserId, card_id: UUID) -> bool: ...

    def reason_for(self, user_id: UserId, card_id: UUID) -> str | None: ...

    def suspended_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
    ) -> set[UUID]: ...

    def suspend(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        reason: str,
        now: datetime,
        note: str | None = None,
    ) -> None: ...

    def unsuspend(self, user_id: UserId, card_id: UUID) -> None: ...


class CardFlagRepository(Protocol):
    def get(self, user_id: UserId, card_id: UUID) -> int:
        """Return the card's flag (1-7), or 0 when it is unflagged."""
        ...

    def get_many(
        self, user_id: UserId, card_ids: Sequence[UUID]
    ) -> dict[UUID, int]:
        """Flags for a batch of cards; unflagged cards are absent."""
        ...

    def set(
        self,
        user_id: UserId,
        card_id: UUID,
        flag: int,
        *,
        now: datetime,
    ) -> None:
        """Set or clear (``flag == 0``) the card's flag."""
        ...


class CardBurialRepository(Protocol):
    def buried_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
        *,
        on_day: str,
    ) -> set[UUID]:
        """Cards whose burial is still active on the ISO study day."""
        ...

    def until_day(self, user_id: UserId, card_id: UUID, *, on_day: str) -> str | None:
        """The ISO day the card stays buried through, or ``None``."""
        ...

    def bury(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        now: datetime,
        until_day: str,
        reason: Literal["manual", "auto"] = "manual",
        source_log_id: UUID | None = None,
    ) -> None:
        """Create a burial; ``auto`` never replaces an existing burial."""
        ...

    def unbury(self, user_id: UserId, card_id: UUID) -> None: ...


class CardSkipRepository(Protocol):
    def grade_count_on_day(self, user_id: UserId, day: StudyDay) -> int:
        """Reviews graded by the user on one study day."""
        ...

    def skipped_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
        *,
        on_day: str,
        grades_today: int,
    ) -> set[UUID]:
        """Cards deferred on ``on_day`` whose threshold is not reached yet."""
        ...

    def skip(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        study_day: str,
        after_grade_count: int,
        created_at: datetime,
    ) -> None:
        """Create or replace the card's same-day skip row."""
        ...

    def clear(self, user_id: UserId, card_id: UUID) -> None: ...


class BrowserRepository(Protocol):
    def list_for_user(self, user_id: UserId) -> Sequence[BrowserRecord]:
        """Every actionable card of the user's library, with note and card data."""
        ...

    def list_statistics_for_user(
        self,
        user_id: UserId,
    ) -> Sequence[StatisticsCardSource]:
        """Narrow card projection for statistics (no text, tags, or metadata)."""
        ...

    def note_study_summaries(
        self,
        user_id: UserId,
        note_ids: Collection[UUID],
        *,
        recent_limit: int = 6,
    ) -> Mapping[UUID, NoteStudySummary]:
        """Review totals and the last ``recent_limit`` ratings per note.

        Only active card bindings count. Notes without logs are absent from the
        mapping; callers treat them as zero reviews and no grades.
        """
        ...

    def search_page(
        self,
        user_id: UserId,
        expression: Any,
        context: BrowserSearchContext,
        *,
        sort: str,
        direction: str,
        limit: int,
        offset: int,
        note_ids: frozenset[UUID] | None = None,
        relevance_order: Sequence[UUID] | None = None,
    ) -> BrowserSearchPage | None:
        """One page from the compiled SQL path, or None to use the fallback."""
        ...

    def note_ids_for_search(
        self,
        user_id: UserId,
        expression: Any,
        context: BrowserSearchContext,
    ) -> tuple[UUID, ...] | None: ...

    def card_ids_for_search(
        self,
        user_id: UserId,
        expression: Any,
        context: BrowserSearchContext,
        *,
        note_ids: frozenset[UUID] | None = None,
    ) -> tuple[UUID, ...] | None: ...

    def ordered_card_ids_for_search(
        self,
        user_id: UserId,
        expression: Any,
        context: BrowserSearchContext,
        *,
        sort: str,
        direction: str,
        note_ids: frozenset[UUID] | None = None,
        relevance_order: Sequence[UUID] | None = None,
    ) -> tuple[UUID, ...] | None: ...

    def records_for_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> Sequence[BrowserRecord]:
        """Project browser records for the given ids, preserving their order."""
        ...

    def aggregate_counts(
        self,
        user_id: UserId,
        *,
        today: date,
        today_start: datetime,
        tomorrow_start: datetime,
        yesterday_start: datetime,
        card_ids: Sequence[UUID] | None = None,
    ) -> BrowserAggregateCounts:
        """Grouped totals for the filter sidebar without materialising rows.

        ``card_ids`` narrows the aggregation to a resolved query + RSD scope;
        ``None`` aggregates the whole library (the unchanged default).
        """
        ...


class RetentionOptionRepository(Protocol):
    def list_for_user(self, user_id: UserId) -> tuple[float, ...]:
        """Ordered retention choices, empty when the user has not customized them."""
        ...

    def replace_for_user(self, user_id: UserId, values: Sequence[float]) -> None: ...


class ReviewRatingKeyRepository(Protocol):
    def list_for_user(self, user_id: UserId) -> dict[int, str]:
        """Rating-to-key bindings, empty when the user has not customized them."""
        ...

    def replace_for_user(self, user_id: UserId, bindings: Mapping[int, str]) -> None: ...


class BrowserSettingsRepository(Protocol):
    def get_for_user(self, user_id: UserId) -> BrowserSettings | None:
        """The stored preferences, or None when the user has not customized them."""
        ...

    def upsert_for_user(
        self,
        user_id: UserId,
        settings: BrowserSettings,
        *,
        updated_at: datetime,
    ) -> None: ...


class SuggestionSettingsRepository(Protocol):
    def get_for_user(self, user_id: UserId) -> SuggestionSettings | None:
        """The stored preferences, or None when the user has not customized them."""
        ...

    def upsert_for_user(
        self,
        user_id: UserId,
        settings: SuggestionSettings,
        *,
        updated_at: datetime,
    ) -> None: ...


@dataclass(frozen=True, slots=True)
class ScheduleChangeRecord:
    """One explicit due-date move, newest callers may bucket these by review."""

    kind: str
    created_at: datetime
    days: int


class ScheduleChangeRepository(Protocol):
    """Append-only explicit reschedules and their per-card counters."""

    def add(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        kind: str,
        old_due: datetime,
        new_due: datetime,
        days: int,
        created_at: datetime,
    ) -> int: ...

    def count_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        kind: str | None = None,
    ) -> int: ...

    def list_for_card(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> Sequence[ScheduleChangeRecord]: ...


class BatchCardRepository(CardRepository, Protocol):
    """The card store widened with the batch read the content module needs."""

    def get_many(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[Card]: ...


class ContentUnitOfWork(Protocol):
    note_types: NoteTypeRepository
    decks: DeckRepository
    notes: NoteRepository
    options: NoteOptionRepository
    tags: TagRepository
    card_definitions: CardDefinitionRepository
    importances: ImportanceRepository
    groups: GroupRepository
    weight_profiles: WeightProfileRepository
    optimizations: PresetOptimizationRepository
    preset_options: PresetOptionsRepository
    suspensions: CardSuspensionRepository
    flags: CardFlagRepository
    burials: CardBurialRepository
    skips: CardSkipRepository
    retention_options: RetentionOptionRepository
    rating_keys: ReviewRatingKeyRepository
    suggestion_settings: SuggestionSettingsRepository
    browser_settings: BrowserSettingsRepository
    browser: BrowserRepository
    schedule_changes: ScheduleChangeRepository

    cards: CardRepository
    presets: PresetRepository
    settings: UserSettingsRepository
    review_logs: ReviewLogRepository

    def __enter__(self) -> Self: ...

    def __exit__(self, *exc: object) -> None: ...

    def savepoint(self) -> AbstractContextManager[object]:
        """Nest a savepoint so one row can fail without aborting the unit of work."""
        ...

    def commit(self) -> None: ...

    def rollback(self) -> None: ...


class ContentUnitOfWorkFactory(Protocol):
    def __call__(self) -> ContentUnitOfWork: ...
