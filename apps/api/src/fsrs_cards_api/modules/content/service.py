"""Content application service: authoring, taxonomy, importance, and retention.

All writes run in one content unit of work. Content edits never touch FSRS
memory state; creating and deleting notes does create/soft-delete the FSRS cards
that represent them.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from fsrs_core.adapters.fsrs.optimizer import (
    MIN_OPTIMIZATION_REVIEWS,
    RECOMMENDED_OPTIMIZATION_REVIEWS,
    RustOptimizer,
)
from fsrs_core.application.effective_config import EffectiveConfigResolver
from fsrs_core.domain.card import Card
from fsrs_core.domain.config import DailyLimits, SchedulerConfig
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.errors import (
    CardNotFound,
    ConcurrencyConflict,
    InsufficientReviewHistory,
    InvalidRetention,
    PresetNotFound,
    SettingsNotFound,
)
from fsrs_core.kernel.errors import ValidationError as FsrsValidationError
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_calendar import StudyCalendar
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.optimizer import ParameterOptimizer
from fsrs_core.ports.scheduler_engine import SchedulerEngine

from fsrs_cards_api.shared.generation import (
    library_generation,
    retrieval_generation,
)

from .browser_read_model import (
    BROWSER_MAX_LIMIT,
)
from .browser_read_model import (
    browser_counts_from_aggregates as _browser_counts_from_aggregates,
)
from .browser_read_model import (
    browser_row as _browser_row,
)
from .browser_read_model import (
    is_browser_sort as _is_browser_sort,
)
from .browser_read_model import (
    normalize_filter as _normalize_filter,
)
from .browser_read_model import (
    study_day_start as _study_day_start,
)
from .browser_settings import (
    DEFAULT_BROWSER_SETTINGS,
    BrowserSettings,
    BrowserSettingsPatch,
    merge_browser_settings,
)
from .browser_sort import RSD_SORTS, sort_browser_rows
from .daily_limits import (
    DailyLimitClaim,
    DailyLimitPool,
    DeckDailyLimits,
    DeckTodayLimits,
    LimitPoolPolicy,
    descendant_deck_ids,
    resolve_deck_limits,
    resolve_limit_pools,
)
from .deletion import SYSTEM, UNDO, USER, new_deletion_batch
from .duplicates import (
    RECENT_GRADE_LIMIT,
    DuplicateCandidate,
    DuplicateScan,
    attach_study_summaries,
    find_duplicate_groups,
)
from .errors import (
    CardDefinitionNotFound,
    ContentEditConflict,
    DeckHasChildren,
    DeckHasNotes,
    DeckNotFound,
    DuplicateName,
    DuplicateNoteType,
    GroupNotFound,
    InvalidCardAction,
    InvalidDeck,
    InvalidGroup,
    InvalidImportance,
    InvalidImportanceLabels,
    InvalidNote,
    InvalidNoteType,
    InvalidSearch,
    InvalidSettings,
    InvalidWeightProfile,
    NoteNotFound,
    NoteTypeInUse,
    NoteTypeNotFound,
    PresetReferencedByDeck,
    ReservedNoteTypeName,
    TagChangeConflict,
    WeightProfileNotFound,
)
from .hashing import canonical_tag, note_content_hash
from .identifiers import new_note_guid
from .importance import (
    DEFAULT_IMPORTANCE_LABELS,
    ImportanceResolution,
    resolve_importance,
    validate_tenths,
    validate_tier,
)
from .models import (
    BrowserCounts,
    BrowserPage,
    BrowserRecord,
    BrowserRow,
    BrowserSearchContext,
    BuiltinNoteTypeState,
    CardContent,
    CardContext,
    CardDefinition,
    CardFilter,
    CardFlagBulkResult,
    CardRetention,
    CardTemplate,
    CardView,
    CreateNoteCommand,
    Deck,
    DeckCounts,
    Group,
    GroupKind,
    ImportanceLabel,
    Note,
    NoteDeckBulkResult,
    NoteGuidEntry,
    NoteImportCandidate,
    NoteIndexDocument,
    NoteOption,
    NoteOptionInput,
    NotePage,
    NoteProposalPreview,
    NoteTagsBulkResult,
    NoteType,
    NoteTypeField,
    NoteTypeFieldEdit,
    NoteTypeTemplateEdit,
    NoteView,
    PresetOptimization,
    PresetOptimizationOutcome,
    PresetOptimizationStatus,
    PresetOptions,
    PresetRescheduleScope,
    StatisticsCard,
    TagSummary,
    UpdateNoteCommand,
    WeightProfile,
)
from .multiple_choice import (
    DerivedOption,
    choice_number,
    choice_spec,
    derive_options,
    normalize_fields,
)
from .note_tags import normalize_note_tags
from .note_type_definition import (
    NoteTypeDefinition,
    build_note_type_from_definition,
    suffixed_note_type_name,
)
from .note_types import (
    NOTE_TYPE_SCHEMA_VERSION,
    custom_note_type_key,
)
from .ports import BatchCardRepository, ContentUnitOfWork, ContentUnitOfWorkFactory
from .rendering import (
    CHOICES_TOKEN,
    CORRECT_ANSWERS_TOKEN,
    build_card_content,
)
from .rsd import (
    RsdCache,
    RsdCondition,
    RsdEngine,
    RsdInput,
    resolve_rsd_values,
)
from .search import parse_search
from .search_projection import deck_paths
from .suggestion_settings import (
    DEFAULT_SUGGESTION_SETTINGS,
    SuggestionSettings,
    SuggestionSettingsPatch,
    merge_suggestion_settings,
)
from .template_language import (
    SPECIAL_FIELDS,
    Conditional,
    Filter,
    Name,
    TemplateSyntaxError,
    parse_template,
    rewrite_template,
    walk_nodes,
)
from .validation import generation_specs, validate_note_fields

DEFAULT_RETENTION_OPTIONS: tuple[float, ...] = (0.80, 0.85, 0.90, 0.95, 0.97)
MIN_RETENTION = 0.80
MAX_RETENTION = 0.97
MAX_SKIP_COUNT = 1000
# Anki's convention: 1 = Again, 2 = Hard, 3 = Good, 4 = Easy.
DEFAULT_RATING_KEYS: dict[int, str] = {1: "1", 2: "2", 3: "3", 4: "4"}

_MAX_OPTION_POSITIONS = 8

# Bump when the retrieval document composition changes; every vector then
# becomes stale and is re-embedded with the new text.
RETRIEVAL_DOCUMENT_VERSION = 1


def _note_type_search_signature(note_type: NoteType | None) -> str:
    """Stable fingerprint of the field metadata that shapes the index text."""
    if note_type is None:
        return "no-note-type"
    payload = {
        "key": note_type.key,
        "fields": [
            [field.ordinal, field.name, bool(field.exclude_from_search)]
            for field in sorted(note_type.fields, key=lambda field: field.ordinal)
        ],
    }
    return hashlib.sha256(
        json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()


def _retrieval_content_hash(content_hash: str, signature: str) -> str:
    return hashlib.sha256(
        (
            f"retrieval-document-v{RETRIEVAL_DOCUMENT_VERSION}"
            f"\x1f{content_hash}\x1f{signature}"
        ).encode()
    ).hexdigest()


def _index_document(
    view: NoteView,
    note_type: NoteType | None,
) -> NoteIndexDocument:
    excluded = (
        {
            field.name
            for field in note_type.fields
            if field.exclude_from_search
        }
        if note_type is not None
        else set()
    )
    return NoteIndexDocument(
        note_id=view.note.id,
        note_type_key=view.note.note_type_key,
        deck_id=view.note.deck_id,
        fields=dict(view.note.fields),
        index_fields={
            name: value
            for name, value in view.note.fields.items()
            if name not in excluded
        },
        tags=view.tags,
        content_hash=_retrieval_content_hash(
            view.note.content_hash,
            _note_type_search_signature(note_type),
        ),
    )


def _validate_importance_tier(tier: int | None) -> int | None:
    if tier is None:
        return None
    try:
        return validate_tier(tier)
    except ValueError as error:
        raise InvalidImportance(error) from error


def _validate_branch_importance(tenths: int) -> int:
    try:
        value = validate_tenths(tenths)
    except ValueError as error:
        raise InvalidDeck(str(error)) from error
    if value < 10:
        raise InvalidDeck(
            "branch importance must be between 10 and 99 tenths"
        )
    return value


def _validate_retention_override(retention: float | None) -> None:
    if retention is not None and not MIN_RETENTION <= retention <= MAX_RETENTION:
        raise InvalidNote("retention must be between 80% and 97%")


def normalize_guid(value: str | None) -> str:
    """Return a stable external note id, generating a UUID v7 when omitted."""
    if value is None:
        return new_note_guid()
    guid = value.strip()
    if not guid:
        raise InvalidNote("note guid must not be empty")
    if len(guid) > 64:
        raise InvalidNote("note guid must be at most 64 characters")
    return guid


def _take_deleted_binding(
    candidates: list[CardDefinition],
    names: Mapping[UUID, str],
    *,
    template_key: str,
    template_name: str,
    ordinal: int,
) -> CardDefinition | None:
    """Pop a soft-deleted binding that matches a generated card.

    Exact template-key matches win. A template removed and added again keeps
    its name but gets a new key, so a name match restores that card too.
    """
    for index, definition in enumerate(candidates):
        if (
            definition.template_key == template_key
            and definition.ordinal == ordinal
        ):
            return candidates.pop(index)
    folded = template_name.casefold()
    for index, definition in enumerate(candidates):
        if (
            names.get(definition.template_id, "").casefold() == folded
            and definition.ordinal == ordinal
        ):
            return candidates.pop(index)
    return None


@dataclass(frozen=True, slots=True)
class _PreparedNote:
    """Validated, normalized note input; writes nothing by itself."""

    note_type: NoteType
    deck: Deck
    values: dict[str, str]
    derived: tuple[DerivedOption, ...]
    options: tuple[NoteOptionInput, ...]
    specs: tuple[tuple[str, int], ...]
    tag_names: tuple[str, ...]
    content_hash: str


@dataclass(frozen=True, slots=True)
class CreatedNote:
    """What a note creation wrote, without re-reading it from storage."""

    note_id: UUID
    guid: str
    note_type_key: str
    deck_id: UUID
    fields: dict[str, str]
    tags: tuple[str, ...]
    importance_tiers: tuple[int | None, ...]
    retentions: tuple[float | None, ...]
    content_hash: str
    revision: int
    created_at: datetime

    @property
    def card_count(self) -> int:
        return len(self.importance_tiers)


class ContentService:
    def __init__(
        self,
        unit_of_work: ContentUnitOfWorkFactory,
        clock: Clock,
        *,
        browser_search_backend: str = "auto",
        engine: SchedulerEngine | None = None,
        optimizer: ParameterOptimizer | None = None,
    ) -> None:
        if browser_search_backend not in {"auto", "python"}:
            raise ValueError(
                "browser_search_backend must be 'auto' or 'python'"
            )
        self._uow = unit_of_work
        self._clock = clock
        self._browser_search_backend = browser_search_backend
        self._engine = engine
        self._optimizer = optimizer or RustOptimizer()
        self._defaults_ready: set[UserId] = set()
        # Retrieval signatures are derived from note content and note-type
        # definitions; rebuild them after any committed write.
        self._retrieval_hashes: dict[UserId, dict[UUID, str]] = {}
        self._retrieval_generation = -1
        # The statistics panel asks for the same collection rows on every
        # open/refresh; rebuild them after a committed write or a study-day
        # change (the buried flag is evaluated against the current day).
        self._statistics_cards: dict[
            UserId, tuple[int, date, tuple[StatisticsCard, ...]]
        ] = {}
        # Rendered card content depends only on authored data, not scheduling.
        # Keyed by user as well as card id to keep queries user-scoped.
        self._card_contents: dict[tuple[UserId, CardId], CardContent] = {}
        self._card_contents_generation = -1
        # RSD estimates are deterministic per (user, target day, stability,
        # last review, decay). The table, counts, exports, and sorting reuse
        # one bounded map; a review invalidates only the reviewed card.
        self._rsd_cache = RsdCache()

    # -- bootstrap ---------------------------------------------------------

    def ensure_defaults(self, user_id: UserId) -> None:
        """Create the default preset, deck, settings, and labels once.

        Authenticated requests call this before every handler. After the first
        success in this process the check is skipped; deleting a deck or preset
        clears the guard so defaults can be recreated like before.
        """
        if user_id in self._defaults_ready:
            return
        now = self._clock.now_utc()
        with self._uow() as uow:
            presets = uow.presets.list_for_user(user_id)
            if presets:
                preset = presets[0]
            else:
                preset = SchedulingPreset.default(user_id, now=now)
                uow.presets.add(user_id, preset)

            if not uow.decks.list_for_user(user_id):
                deck = Deck(
                    id=uuid4(),
                    user_id=user_id,
                    parent_id=None,
                    name="Default",
                    preset_id=preset.id,
                    retention_override=None,
                    position=0,
                    created_at=now,
                    updated_at=now,
                )
                uow.decks.add(user_id, deck)

            if uow.settings.get(user_id) is None:
                uow.settings.save(
                    UserSettings(user_id=user_id, timezone="UTC"),
                    expected_version=0,
                )

            if not uow.importances.labels(user_id):
                uow.importances.save_labels(
                    user_id,
                    DEFAULT_IMPORTANCE_LABELS,
                    now=now,
                )
            uow.commit()
        self._defaults_ready.add(user_id)

    # -- note types --------------------------------------------------------

    def list_note_types(
        self,
        user_id: UserId,
        *,
        include_hidden: bool = False,
    ) -> Sequence[NoteType]:
        with self._uow() as uow:
            return tuple(
                uow.note_types.list_for_user(
                    user_id,
                    include_hidden=include_hidden,
                )
            )

    def note_type_note_counts(self, user_id: UserId) -> Mapping[UUID, int]:
        with self._uow() as uow:
            return {
                note_type.id: uow.note_types.count_notes(user_id, note_type.id)
                for note_type in uow.note_types.list_for_user(
                    user_id, include_hidden=True
                )
            }

    def get_note_type(self, user_id: UserId, note_type_id: UUID) -> NoteType:
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            return note_type

    def get_note_type_by_key(
        self,
        user_id: UserId,
        key: str,
        *,
        include_hidden: bool = False,
    ) -> NoteType:
        with self._uow() as uow:
            note_type = uow.note_types.get_by_key(
                user_id,
                key,
                include_hidden=include_hidden,
            )
            if note_type is None:
                raise NoteTypeNotFound(key)
            return note_type

    # -- import support ----------------------------------------------------

    def list_import_candidates(
        self,
        user_id: UserId,
        note_type_key: str,
        *,
        deck_id: UUID | None = None,
    ) -> tuple[NoteImportCandidate, ...]:
        """Active notes of one type, optionally limited to a deck's subtree."""
        with self._uow() as uow:
            note_type = uow.note_types.get_by_key(user_id, note_type_key)
            if note_type is None:
                raise NoteTypeNotFound(note_type_key)
            deck_ids: Collection[UUID] | None = None
            if deck_id is not None:
                deck_ids = self._deck_subtree_ids(uow, user_id, deck_id)
            return tuple(
                uow.notes.list_import_candidates(
                    user_id,
                    note_type.id,
                    deck_ids,
                )
            )

    def find_duplicate_notes(
        self,
        user_id: UserId,
        note_type_id: UUID,
        field: str,
        *,
        max_groups: int = 50,
        max_members: int = 10,
    ) -> DuplicateScan:
        """Group active notes of one type by a normalized field value.

        Read-only. Deleted notes are excluded; suspended notes stay in the scan
        because they are still part of the collection. The oldest note in each
        group is the first member and the UI's default keeper.
        """
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            field_names = {item.name for item in note_type.fields}
            if field not in field_names:
                raise InvalidNote(
                    f"Note type {note_type.name!r} has no field {field!r}"
                )
            preview_field = (
                min(note_type.fields, key=lambda item: item.ordinal).name
                if note_type.fields
                else field
            )
            candidates = uow.notes.list_import_candidates(
                user_id,
                note_type.id,
                None,
            )
            scan = find_duplicate_groups(
                (
                    DuplicateCandidate(
                        note_id=candidate.note_id,
                        guid=candidate.guid,
                        deck_id=candidate.deck_id,
                        fields=candidate.fields,
                        created_at=candidate.created_at,
                        card_count=len(candidate.importance_tiers),
                        tags=candidate.tags,
                    )
                    for candidate in candidates
                ),
                field=field,
                preview_field=preview_field,
                max_groups=max_groups,
                max_members=max_members,
            )
            note_ids = [
                note.note_id
                for group in scan.groups
                for note in group.notes
            ]
            summaries = uow.browser.note_study_summaries(
                user_id,
                note_ids,
                recent_limit=RECENT_GRADE_LIMIT,
            )
            return attach_study_summaries(scan, summaries)

    def list_note_guid_index(self, user_id: UserId) -> tuple[NoteGuidEntry, ...]:
        with self._uow() as uow:
            return tuple(uow.notes.list_guid_index(user_id))

    def get_note_by_guid(self, user_id: UserId, guid: str) -> Note | None:
        with self._uow() as uow:
            return uow.notes.get_by_guid(user_id, guid)

    def deck_subtree_ids(
        self,
        user_id: UserId,
        deck_id: UUID,
    ) -> tuple[UUID, ...]:
        with self._uow() as uow:
            return self._deck_subtree_ids(uow, user_id, deck_id)

    def _deck_subtree_ids(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        deck_id: UUID,
    ) -> tuple[UUID, ...]:
        self._require_deck(uow, user_id, deck_id)
        decks = uow.decks.list_for_user(user_id)
        children: dict[UUID | None, list[UUID]] = {}
        for deck in decks:
            children.setdefault(deck.parent_id, []).append(deck.id)
        found: list[UUID] = []
        pending = [deck_id]
        seen: set[UUID] = set()
        while pending:
            current = pending.pop()
            if current in seen:
                continue
            seen.add(current)
            found.append(current)
            pending.extend(children.get(current, ()))
        return tuple(found)

    def create_note_type(
        self,
        user_id: UserId,
        name: str,
        clone_from_key: str,
        *,
        reuse_reserved_name: bool = False,
    ) -> NoteType:
        cleaned = self._clean_note_type_name(name)
        now = self._clock.now_utc()
        with self._uow() as uow:
            source = uow.note_types.get_by_key(user_id, clone_from_key)
            if source is None:
                raise NoteTypeNotFound(clone_from_key)
            self._check_note_type_name(
                uow,
                user_id,
                cleaned,
                reuse_reserved_name=reuse_reserved_name,
            )
            clone = NoteType(
                id=uuid4(),
                user_id=user_id,
                key=custom_note_type_key(cleaned, uuid4().hex[:8]),
                name=cleaned,
                schema_version=NOTE_TYPE_SCHEMA_VERSION,
                fields=source.fields,
                templates=tuple(
                    CardTemplate(
                        id=uuid4(),
                        key=template.key,
                        name=template.name,
                        ordinal=template.ordinal,
                        render=dict(template.render),
                    )
                    for template in source.templates
                ),
                latex_header=source.latex_header,
                latex_footer=source.latex_footer,
                latex_svg=source.latex_svg,
                allows_multiple_correct=source.allows_multiple_correct,
                quick_add=False,
            )
            uow.note_types.add(clone, now=now)
            uow.commit()
            return clone

    @classmethod
    def validate_note_type_definition(
        cls,
        definition: NoteTypeDefinition,
    ) -> tuple[NoteTypeDefinition, tuple[str, ...]]:
        """Validate an ID-free note-type definition before it is stored.

        The reconstruction must stand on its own: every template reference names an
        imported field, and nothing depends on a built-in key or an existing row.
        """
        warnings: list[str] = []
        name = cls._clean_note_type_name(definition.name)

        fields = tuple(definition.fields)
        if not fields:
            raise InvalidNoteType("a note type needs at least one field")
        if len(fields) > 100:
            raise InvalidNoteType("a note type can have at most 100 fields")
        ordinals = [field.ordinal for field in fields]
        if any(ordinal < 0 for ordinal in ordinals):
            raise InvalidNoteType("field ordinals must not be negative")
        if len(set(ordinals)) != len(ordinals):
            raise InvalidNoteType("field ordinals must be unique")
        for field in fields:
            if field.field_type not in ("text", "options"):
                raise InvalidNoteType(
                    f"unsupported field type {field.field_type!r}"
                )
            if field.description is not None and len(field.description) > 2000:
                raise InvalidNoteType(
                    "a field description must be at most 2000 characters"
                )
            if field.font_name is not None and len(field.font_name) > 100:
                raise InvalidNoteType(
                    "a field font name must be at most 100 characters"
                )
            if field.font_size is not None and not 6 <= field.font_size <= 72:
                raise InvalidNoteType(
                    "a field font size must be between 6 and 72"
                )
        if definition.sort_field_ordinal not in set(ordinals):
            raise InvalidNoteType("the sort field must name an existing field")

        templates = tuple(definition.templates)
        if not templates:
            raise InvalidNoteType("a note type needs at least one card type")
        if len(templates) > 50:
            raise InvalidNoteType("a note type can have at most 50 card types")
        template_ordinals = [template.ordinal for template in templates]
        if any(ordinal < 0 for ordinal in template_ordinals):
            raise InvalidNoteType("template ordinals must not be negative")
        if len(set(template_ordinals)) != len(template_ordinals):
            raise InvalidNoteType("template ordinals must be unique")
        keys = [template.key for template in templates]
        if any(not key or len(key) > 50 for key in keys):
            raise InvalidNoteType("template keys must be 1-50 characters")
        if len({key.casefold() for key in keys}) != len(keys):
            raise InvalidNoteType("template keys must be unique")

        kinds = {
            str(template.render.get("kind", "basic")) for template in templates
        }
        if len(kinds) != 1:
            raise InvalidNoteType("all card types must share one kind")
        kind = next(iter(kinds))
        if kind not in (
            "basic",
            "cloze",
            "multiple_choice",
            "image_occlusion",
        ):
            raise InvalidNoteType(f"unsupported card type kind {kind!r}")
        if definition.allows_multiple_correct and kind != "multiple_choice":
            raise InvalidNoteType(
                "only multiple-choice note types accept multiple correct answers"
            )

        field_names = {field.name for field in fields}
        for template in templates:
            for key in (
                "question",
                "answer",
                "requires_field",
                "answer_mode",
                "field",
                "image_field",
                "header_field",
                "extra_field",
                "correct_field",
                "css",
            ):
                value = template.render.get(key)
                if value is not None and not isinstance(value, str):
                    raise InvalidNoteType(f"template {key} must be text")
            css = template.render.get("css")
            if css is not None and len(css) > 20_000:
                raise InvalidNoteType(
                    "template CSS must be at most 20000 characters"
                )

        if kind == "cloze":
            if len(templates) != 1:
                raise InvalidNoteType(
                    "cloze note types have exactly one card type"
                )
            render = templates[0].render
            if render.get("field", "text") not in field_names:
                raise InvalidNoteType(
                    "the cloze field must name an existing field"
                )
            extra_field = render.get("extra_field")
            if extra_field is not None and extra_field not in field_names:
                raise InvalidNoteType(
                    "the cloze extra field must name an existing field"
                )
        elif kind == "image_occlusion":
            if len(templates) != 1:
                raise InvalidNoteType(
                    "image occlusion note types have exactly one card type"
                )
            render = templates[0].render
            for key, default in (
                ("field", "occlusion"),
                ("image_field", "image"),
            ):
                if render.get(key, default) not in field_names:
                    raise InvalidNoteType(
                        f"the image occlusion {key.replace('_', ' ')} must "
                        "name an existing field"
                    )
            for key in ("header_field", "extra_field"):
                value = render.get(key)
                if value is not None and value not in field_names:
                    raise InvalidNoteType(
                        f"the image occlusion {key.replace('_', ' ')} must "
                        "name an existing field"
                    )
        elif kind == "multiple_choice":
            choices = sorted(
                (
                    field.name
                    for field in fields
                    if choice_number(field.name) is not None
                ),
                key=lambda choice: choice_number(choice) or 0,
            )
            correct_fields = [
                template.render["correct_field"]
                for template in templates
                if isinstance(template.render.get("correct_field"), str)
            ]
            if choices and not correct_fields:
                raise InvalidNoteType(
                    "a field-based multiple-choice type needs a "
                    "correct-answer field"
                )
            for correct_field in correct_fields:
                if correct_field not in field_names:
                    raise InvalidNoteType(
                        "the correct-answer field must name an existing field"
                    )
            if correct_fields and not choices:
                raise InvalidNoteType(
                    "the correct-answer field needs choice_1 through "
                    "choice_12 fields"
                )
            if not choices and not correct_fields:
                warnings.append(
                    "Legacy option-row Multiple Choice: per-note option rows "
                    "are note data and are not carried by this file."
                )
            for template in templates:
                marker = template.render.get("choice_fields")
                if marker is None:
                    continue
                if not isinstance(marker, list) or any(
                    not isinstance(choice, str) for choice in marker
                ):
                    raise InvalidNoteType(
                        "choice_fields must be a list of field names"
                    )
                if sorted(marker) != choices:
                    warnings.append(
                        f"Template {template.name!r} has a stale "
                        "choice_fields marker; field names are authoritative."
                    )

        provisional = NoteType(
            id=uuid4(),
            user_id=None,
            key="definition",
            name=name,
            schema_version=NOTE_TYPE_SCHEMA_VERSION,
            fields=fields,
            templates=tuple(
                CardTemplate(
                    id=uuid4(),
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=dict(template.render),
                )
                for template in templates
            ),
            latex_header=definition.latex_header,
            latex_footer=definition.latex_footer,
            latex_svg=definition.latex_svg,
            sort_field_ordinal=definition.sort_field_ordinal,
            allows_multiple_correct=definition.allows_multiple_correct,
            quick_add=definition.quick_add,
        )
        cleaned_fields = cls._validated_field_edits(
            provisional,
            [
                NoteTypeFieldEdit(
                    name=field.name,
                    description=field.description,
                    font_name=field.font_name,
                    font_size=field.font_size,
                    html_editor=field.html_editor,
                    rtl=field.rtl,
                    collapsed=field.collapsed,
                    exclude_from_search=field.exclude_from_search,
                )
                for field in fields
            ],
        )
        for field, edit in zip(fields, cleaned_fields, strict=True):
            if edit.name != field.name:
                raise InvalidNoteType(
                    f"field name {field.name!r} is not canonical; "
                    f"use {edit.name!r}"
                )
        cls._validated_template_edits(
            provisional,
            [
                NoteTypeTemplateEdit(
                    name=template.name,
                    original_key=template.key,
                    question=template.render.get("question"),
                    answer=template.render.get("answer"),
                    requires_field=template.render.get("requires_field"),
                    answer_mode=template.render.get("answer_mode"),
                    css=template.render.get("css"),
                )
                for template in templates
            ],
        )

        if definition.schema_version != NOTE_TYPE_SCHEMA_VERSION:
            warnings.append(
                "The file declares note-type schema version "
                f"{definition.schema_version}; version "
                f"{NOTE_TYPE_SCHEMA_VERSION} is used."
            )
        normalized = replace(
            definition,
            name=name,
            schema_version=NOTE_TYPE_SCHEMA_VERSION,
            fields=tuple(sorted(fields, key=lambda field: field.ordinal)),
            templates=tuple(
                sorted(templates, key=lambda template: template.ordinal)
            ),
        )
        return normalized, tuple(warnings)

    def create_note_type_from_definition(
        self,
        user_id: UserId,
        definition: NoteTypeDefinition,
        *,
        requested_name: str | None = None,
    ) -> NoteType:
        """Create a user-owned note type from a portable definition.

        The definition is validated first; the name and key are then resolved
        inside the write unit of work so an existing type is never touched and a
        taken name receives an ``(imported)`` suffix.
        """
        normalized, _warnings = self.validate_note_type_definition(definition)
        base_name = (
            self._clean_note_type_name(requested_name)
            if requested_name is not None
            else normalized.name
        )
        now = self._clock.now_utc()
        with self._uow() as uow:
            # Imports never stop for a name conflict: hidden tombstones are
            # included so the new type gets an "(imported)" suffix instead.
            existing = uow.note_types.list_for_user(
                user_id, include_hidden=True
            )
            taken = {note_type.name.casefold() for note_type in existing}
            name = (
                base_name
                if base_name.casefold() not in taken
                else suffixed_note_type_name(base_name, taken)
            )
            used_keys = {note_type.key for note_type in existing}
            key = custom_note_type_key(name, f"import{uuid4().hex[:8]}")
            while key in used_keys:
                key = custom_note_type_key(name, f"import{uuid4().hex[:8]}")
            created = build_note_type_from_definition(
                normalized,
                user_id=user_id,
                name=name,
                key=key,
            )
            uow.note_types.add(created, now=now)
            uow.commit()
            return created

    def rename_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
        name: str,
        *,
        reuse_reserved_name: bool = False,
    ) -> NoteType:
        cleaned = self._clean_note_type_name(name)
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            self._check_note_type_name(
                uow,
                user_id,
                cleaned,
                exclude_id=note_type_id,
                reuse_reserved_name=reuse_reserved_name,
            )
            renamed = replace(note_type, name=cleaned)
            uow.note_types.save(user_id, renamed, now=now)
            uow.notes.rebuild_search_index(user_id, note_type_id)
            uow.commit()
            return renamed

    def update_note_type_options(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        latex_header: str | None,
        latex_footer: str | None,
        latex_svg: bool,
        allows_multiple_correct: bool | None = None,
        quick_add: bool | None = None,
    ) -> NoteType:
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            if (
                allows_multiple_correct is not None
                and allows_multiple_correct
                and note_type.kind != "multiple_choice"
            ):
                raise InvalidNoteType(
                    "only multiple-choice note types accept multiple correct answers"
                )
            updated = replace(
                note_type,
                latex_header=latex_header,
                latex_footer=latex_footer,
                latex_svg=latex_svg,
                allows_multiple_correct=(
                    note_type.allows_multiple_correct
                    if allows_multiple_correct is None
                    else allows_multiple_correct
                ),
                quick_add=(
                    note_type.quick_add if quick_add is None else quick_add
                ),
            )
            uow.note_types.save(user_id, updated, now=now)
            uow.commit()
            return updated

    def delete_note_type(self, user_id: UserId, note_type_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            # Only active notes block deletion; the note list reports the same
            # count. Soft-deleted notes still reference the row and their
            # review history is never purged, so a type that has history is
            # hidden rather than hard-deleted. A note moved to another type
            # leaves its old card definitions (with their cards) behind, so
            # those count as history too; deleting the templates would violate
            # the card_definitions foreign key.
            note_count = uow.note_types.count_notes(user_id, note_type_id)
            if note_count:
                raise NoteTypeInUse(note_type_id, note_count)
            has_history = bool(
                uow.note_types.count_notes(
                    user_id, note_type_id, include_deleted=True
                )
            )
            has_card_history = bool(
                uow.card_definitions.count_for_note_type(
                    user_id, note_type_id
                )
            )
            if note_type.is_builtin or has_history or has_card_history:
                # Built-ins are shared rows; hiding removes them for this user
                # so another profile cannot lose a default note type.
                uow.note_types.hide(user_id, note_type_id, now=now)
            else:
                uow.note_types.delete(note_type_id)
            uow.commit()

    def list_default_note_types(
        self,
        user_id: UserId,
    ) -> Sequence[BuiltinNoteTypeState]:
        with self._uow() as uow:
            return tuple(uow.note_types.list_builtin_states(user_id))

    def restore_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> NoteType:
        """Unhide a shared default and clear this user's overrides.

        Editing fields or templates materializes a user-owned copy and hides the
        built-in; restoring brings back the pristine default without touching
        that copy or its notes. A name already taken by a copy is avoided with
        a ``(restored)`` suffix.
        """
        now = self._clock.now_utc()
        with self._uow() as uow:
            state = next(
                (
                    entry
                    for entry in uow.note_types.list_builtin_states(user_id)
                    if entry.id == note_type_id
                ),
                None,
            )
            if state is None:
                raise NoteTypeNotFound(str(note_type_id))
            # Hidden types keep their names reserved, so restoring a default
            # into one of those names gets the "(restored)" suffix.
            taken = {
                other.name.casefold()
                for other in uow.note_types.list_for_user(
                    user_id, include_hidden=True
                )
                if other.id != note_type_id
            }
            name: str | None = None
            if state.name.casefold() in taken:
                name = self._restored_note_type_name(state.name, taken)
            uow.note_types.restore_prefs(
                user_id, note_type_id, name=name, now=now
            )
            uow.commit()
            restored = uow.note_types.get(
                user_id, note_type_id, include_hidden=True
            )
            if restored is None:
                raise NoteTypeNotFound(str(note_type_id))
            return restored

    @staticmethod
    def _restored_note_type_name(base: str, taken: set[str]) -> str:
        return suffixed_note_type_name(base, taken, label="restored")

    def update_note_type_fields(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        fields: Sequence[NoteTypeFieldEdit],
        sort_field_index: int,
    ) -> NoteType:
        """Apply the Fields window's edits to one note type.

        Built-in types are materialized as a user-owned copy on the first edit
        (ADR 0032): the user's notes and card bindings move to the copy and the
        shared built-in is hidden for this profile. Renames and deletions are
        propagated to note field values and to template render documents.
        """
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            edits = self._validated_field_edits(note_type, fields)
            if not 0 <= sort_field_index < len(edits):
                raise InvalidNoteType("sort field index is out of range")

            if note_type.is_builtin:
                note_type = self._materialize_note_type(
                    uow, user_id, note_type, now, rehash=False
                )

            existing = {field.name: field for field in note_type.fields}
            rename_map = {
                edit.original_name: edit.name
                for edit in edits
                if edit.original_name is not None
                and edit.original_name != edit.name
            }
            deleted = sorted(set(existing) - {edit.original_name for edit in edits})
            added = [edit.name for edit in edits if edit.original_name is None]

            new_fields = tuple(
                NoteTypeField(
                    name=edit.name,
                    field_type=(
                        existing[edit.original_name].field_type
                        if edit.original_name is not None
                        else "text"
                    ),
                    required=(
                        existing[edit.original_name].required
                        if edit.original_name is not None
                        else False
                    ),
                    ordinal=index,
                    description=(edit.description or None),
                    font_name=(edit.font_name or None),
                    font_size=edit.font_size,
                    html_editor=edit.html_editor,
                    rtl=edit.rtl,
                    collapsed=edit.collapsed,
                    exclude_from_search=edit.exclude_from_search,
                )
                for index, edit in enumerate(edits)
            )

            new_templates = tuple(
                CardTemplate(
                    id=template.id,
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=self._rewrite_render(
                        template.render,
                        rename_map=rename_map,
                        deleted=deleted,
                        added=added,
                    ),
                )
                for template in note_type.templates
            )

            self._migrate_note_fields(
                uow,
                user_id,
                note_type.id,
                note_type.key,
                rename_map,
                deleted,
                added,
                now,
            )
            updated = replace(
                note_type,
                fields=new_fields,
                templates=new_templates,
                sort_field_ordinal=sort_field_index,
            )
            uow.note_types.replace_fields(note_type.id, new_fields)
            for template, original in zip(new_templates, note_type.templates, strict=True):
                if dict(template.render) != dict(original.render):
                    uow.note_types.update_template(template.id, render=template.render)
            uow.note_types.save(user_id, updated, now=now)
            # Metadata changes (rename, exclusion, sort field) do not always
            # rewrite notes, so rebuild the derived projection for the type.
            uow.notes.rebuild_search_index(user_id, note_type.id)
            uow.commit()
            return updated

    _FIELD_NAME_STRIP = str.maketrans({"{": None, "}": None, ":": None, '"': None})

    @classmethod
    def _validated_field_edits(
        cls,
        note_type: NoteType,
        fields: Sequence[NoteTypeFieldEdit],
    ) -> tuple[NoteTypeFieldEdit, ...]:
        if not fields:
            raise InvalidNoteType("a note type needs at least one field")
        if len(fields) > 100:
            raise InvalidNoteType("a note type can have at most 100 fields")
        field_based_mc = (
            note_type.kind == "multiple_choice"
            and choice_spec(note_type) is not None
        )
        existing = {field.name for field in note_type.fields}
        seen_originals: set[str] = set()
        seen_names: set[str] = set()
        cleaned: list[NoteTypeFieldEdit] = []
        for edit in fields:
            name = (
                edit.name.strip()
                .lstrip("#/^")
                .translate(cls._FIELD_NAME_STRIP)
                .strip()
            )
            if not name:
                raise InvalidNoteType("field name must not be empty")
            if len(name) > 50:
                raise InvalidNoteType("field name must be at most 50 characters")
            if (
                field_based_mc
                and re.fullmatch(r"choice_\d+", name)
                and choice_number(name) is None
            ):
                raise InvalidNoteType(
                    "Multiple Choice supports choice_1 through choice_12"
                )
            key = name.casefold()
            if key in seen_names:
                raise InvalidNoteType(f"duplicate field name {name!r}")
            seen_names.add(key)
            if edit.original_name is not None:
                if edit.original_name not in existing:
                    raise InvalidNoteType(f"unknown field {edit.original_name!r}")
                if edit.original_name in seen_originals:
                    raise InvalidNoteType(
                        f"field {edit.original_name!r} appears twice"
                    )
                seen_originals.add(edit.original_name)
            cleaned.append(replace(edit, name=name))
        # A field that is absent from the submitted list is deleted; the
        # Fields window always sends the complete list.
        return tuple(cleaned)

    @classmethod
    def _rewrite_render(
        cls,
        render: Mapping[str, Any],
        *,
        rename_map: Mapping[str, str],
        deleted: Sequence[str],
        added: Sequence[str] = (),
    ) -> Mapping[str, Any]:
        removed = set(deleted)

        rewritten: dict[str, Any] = dict(render)
        for key in ("question", "answer"):
            value = rewritten.get(key)
            if isinstance(value, str):
                rewritten[key] = rewrite_template(
                    value, rename=rename_map, removed=removed
                )
        cloze_field = rewritten.get("field")
        if isinstance(cloze_field, str):
            if cloze_field in removed:
                raise InvalidNoteType(
                    f"the cloze field {cloze_field!r} cannot be deleted"
                )
            rewritten["field"] = rename_map.get(cloze_field, cloze_field)
        elif rewritten.get("kind") == "cloze":
            # Older rows predate the explicit cloze field.
            if "text" in removed:
                raise InvalidNoteType("the cloze field 'text' cannot be deleted")
            rewritten["field"] = rename_map.get("text", "text")
        required = rewritten.get("requires_field")
        if isinstance(required, str):
            if required in removed:
                rewritten.pop("requires_field")
            else:
                rewritten["requires_field"] = rename_map.get(required, required)
        image_field = rewritten.get("image_field")
        if isinstance(image_field, str):
            if image_field in removed:
                raise InvalidNoteType(
                    f"the image field {image_field!r} cannot be deleted"
                )
            rewritten["image_field"] = rename_map.get(image_field, image_field)
        for key in ("header_field", "extra_field"):
            value = rewritten.get(key)
            if not isinstance(value, str):
                continue
            if value in removed:
                rewritten.pop(key)
            else:
                rewritten[key] = rename_map.get(value, value)
        choice_fields = rewritten.get("choice_fields")
        if isinstance(choice_fields, list):
            choices = [
                rename_map.get(name, name)
                for name in choice_fields
                if isinstance(name, str) and name not in removed
            ]
            for name in added:
                if name in choices:
                    continue
                if re.fullmatch(r"choice_(?:1[0-2]|[1-9])", name):
                    choices.append(name)
            choices.sort(
                key=lambda name: (
                    int(name.rsplit("_", 1)[1])
                    if re.fullmatch(r"choice_(?:1[0-2]|[1-9])", name)
                    else 99
                )
            )
            if len(choices) < 2:
                raise InvalidNoteType(
                    "a field-based multiple-choice type needs at least two choice fields"
                )
            rewritten["choice_fields"] = choices
        correct_field = rewritten.get("correct_field")
        if isinstance(correct_field, str):
            if correct_field in removed:
                raise InvalidNoteType(
                    f"the correct-answer field {correct_field!r} cannot be deleted"
                )
            rewritten["correct_field"] = rename_map.get(
                correct_field, correct_field
            )
        return rewritten

    def _migrate_note_fields(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_type_id: UUID,
        note_type_key: str,
        rename_map: Mapping[str, str],
        deleted: Sequence[str],
        added: Sequence[str],
        now: datetime,
    ) -> None:
        removed = set(deleted)
        for chunk in uow.notes.iter_for_note_type(user_id, note_type_id):
            tags_by_note = uow.tags.list_for_notes(
                user_id, [note.id for note in chunk]
            )
            updates: list[Note] = []
            for note in chunk:
                # Rename in one pass over the original names: renaming field by
                # field mutates the mapping being walked, so a swap (Front ->
                # Back with Back -> Front in the same save) would overwrite a
                # value.
                values = {
                    rename_map.get(name, name): value
                    for name, value in note.fields.items()
                    if name not in removed
                }
                for name in added:
                    values.setdefault(name, "")
                # Recompute even when the values are unchanged: materializing
                # a built-in changes the note type key, which is part of the
                # hash.
                tags = tags_by_note.get(note.id, ())
                content_hash = note_content_hash(note_type_key, values, tags)
                revision = note.revision + (
                    1 if content_hash != note.content_hash else 0
                )
                if (
                    values == dict(note.fields)
                    and content_hash == note.content_hash
                ):
                    continue
                updates.append(
                    replace(
                        note,
                        fields=values,
                        content_hash=content_hash,
                        revision=revision,
                        updated_at=now,
                    )
                )
            uow.notes.save_many(user_id, updates)

    def update_note_type_templates(
        self,
        user_id: UserId,
        note_type_id: UUID,
        *,
        templates: Sequence[NoteTypeTemplateEdit],
    ) -> NoteType:
        """Apply the Cards window's edits to one note type (Anki-style).

        Adding a template creates a card for every existing note whose fields
        satisfy it; removing one soft-deletes that card type's cards; renaming
        and reordering touch no cards. Built-in types materialize first
        (ADR 0032). Cloze note types keep their single template.
        """
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_type = uow.note_types.get(user_id, note_type_id)
            if note_type is None:
                raise NoteTypeNotFound(str(note_type_id))
            edits = self._validated_template_edits(note_type, templates)

            if note_type.is_builtin:
                note_type = self._materialize_note_type(uow, user_id, note_type, now)

            existing = {template.key: template for template in note_type.templates}
            kept_keys = {edit.original_key for edit in edits if edit.original_key}

            new_templates: list[CardTemplate] = []
            for index, edit in enumerate(edits):
                if edit.original_key is not None:
                    source = existing[edit.original_key]
                    new_templates.append(
                        replace(
                            source,
                            name=edit.name,
                            ordinal=index,
                            render=self._template_render(
                                edit, source.render, note_type.kind
                            ),
                        )
                    )
                else:
                    template = CardTemplate(
                        id=uuid4(),
                        key=custom_note_type_key(edit.name, uuid4().hex[:8]),
                        name=edit.name,
                        ordinal=index,
                        render=self._template_render(
                            edit,
                            self._template_base_render(note_type),
                            note_type.kind,
                        ),
                    )
                    new_templates.append(template)

            for key, template in existing.items():
                if key in kept_keys:
                    continue
                uow.card_definitions.soft_delete_for_template(
                    user_id, template.id, now=now
                )
                uow.note_types.soft_delete_template(template.id, now=now)

            for template, edit in zip(new_templates, edits, strict=True):
                if edit.original_key is not None:
                    uow.note_types.update_template(
                        template.id,
                        name=template.name,
                        render=template.render,
                    )
                else:
                    uow.note_types.add_template(
                        note_type.id, template, ordinal=100_000 + template.ordinal
                    )
            uow.note_types.reorder_templates(
                note_type.id, [template.id for template in new_templates]
            )

            updated_note_type = replace(
                note_type, templates=tuple(new_templates)
            )
            self._reconcile_template_cards(
                uow, user_id, updated_note_type, now
            )
            uow.notes.rebuild_search_index(user_id, note_type.id)

            uow.commit()
            return updated_note_type

    def _reconcile_template_cards(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_type: NoteType,
        now: datetime,
    ) -> None:
        """Add or remove cards after a template edit.

        A new card type must be created for eligible notes, and a front
        conditional that no longer holds must remove its card. Both go through
        ``_sync_cards`` so review history is preserved by soft deletion.
        """
        if note_type.kind in ("cloze", "image_occlusion"):
            return
        decks: dict[UUID, Any] = {}
        for chunk in uow.notes.iter_for_note_type(user_id, note_type.id):
            notes = [note for note in chunk if note.deleted_at is None]
            if not notes:
                continue
            note_ids = [note.id for note in notes]
            tags_by_note = uow.tags.list_for_notes(user_id, note_ids)
            active_by_note = uow.card_definitions.list_active_for_notes(
                user_id, note_ids
            )
            card_ids = [
                definition.fsrs_card_id
                for definitions in active_by_note.values()
                for definition in definitions
            ]
            cards = cast(BatchCardRepository, uow.cards).get_many(
                user_id, card_ids
            )
            cards_by_id = {card.id: card for card in cards}
            removed: list[CardDefinition] = []
            for note in notes:
                specs = self._generation_specs(
                    note_type,
                    note.fields,
                    tags=tags_by_note.get(note.id, ()),
                    allow_empty=True,
                )
                deck = decks.get(note.deck_id)
                if deck is None:
                    deck = uow.decks.get(user_id, note.deck_id)
                    if deck is None:
                        continue
                    decks[note.deck_id] = deck
                # New cards inherit the note's importance by having no
                # override; only retention is copied so a note never reports
                # mixed values.
                active = active_by_note.get(note.id, ())
                retention: float | None = None
                if active:
                    sibling = cards_by_id.get(active[0].fsrs_card_id)
                    if sibling is not None:
                        retention = sibling.retention_override
                self._sync_cards(
                    uow,
                    user_id,
                    note,
                    note_type,
                    specs,
                    preset_id=deck.preset_id,
                    now=now,
                    retention_override=retention,
                    existing=active,
                    cards_by_id=cards_by_id,
                    pending_deletes=removed,
                )
            uow.card_definitions.save_many(user_id, removed)

    _TEMPLATE_NAME_STRIP = str.maketrans({'"': None})

    @classmethod
    def _validated_template_edits(
        cls,
        note_type: NoteType,
        templates: Sequence[NoteTypeTemplateEdit],
    ) -> tuple[NoteTypeTemplateEdit, ...]:
        if not templates:
            raise InvalidNoteType("a note type needs at least one card type")
        if len(templates) > 50:
            raise InvalidNoteType("a note type can have at most 50 card types")
        existing = {template.key for template in note_type.templates}
        existing_render = {
            template.key: template.render for template in note_type.templates
        }
        inherited_base = cls._template_base_render(note_type)
        field_names = {field.name for field in note_type.fields}
        seen_originals: set[str] = set()
        seen_names: set[str] = set()
        cleaned: list[NoteTypeTemplateEdit] = []
        for edit in templates:
            name = edit.name.replace('"', "").strip()
            if not name:
                raise InvalidNoteType("card type name must not be empty")
            if len(name) > 100:
                raise InvalidNoteType("card type name must be at most 100 characters")
            key = name.casefold()
            if key in seen_names:
                raise InvalidNoteType(f"duplicate card type name {name!r}")
            seen_names.add(key)
            if edit.original_key is not None:
                if edit.original_key not in existing:
                    raise InvalidNoteType(
                        f"unknown card type {edit.original_key!r}"
                    )
                if edit.original_key in seen_originals:
                    raise InvalidNoteType(
                        f"card type {edit.original_key!r} appears twice"
                    )
                seen_originals.add(edit.original_key)
            requires = edit.requires_field
            if requires is not None and requires not in field_names:
                raise InvalidNoteType(f"unknown field {requires!r}")
            answer_mode = edit.answer_mode
            if answer_mode not in (None, "typed"):
                raise InvalidNoteType("unsupported answer mode")
            if note_type.kind not in ("cloze", "image_occlusion"):
                base_render = (
                    existing_render[edit.original_key]
                    if edit.original_key is not None
                    else inherited_base
                )
                base_kind = str(base_render.get("kind", note_type.kind))
                field_based_mc = (
                    note_type.kind == "multiple_choice"
                    and base_kind == "multiple_choice"
                    and choice_spec(note_type) is not None
                )
                typed_count = 0
                for source, is_front in (
                    (edit.question, True),
                    (edit.answer, False),
                ):
                    if source is None:
                        continue
                    typed_count += cls._validate_template_source(
                        source,
                        is_front=is_front,
                        field_names=field_names,
                        field_based_mc=field_based_mc,
                        virtual_counts={},
                    )
                if typed_count > 1:
                    raise InvalidNoteType(
                        "a card type may use one {{type:...}} box"
                    )
                if not (edit.question or "").strip():
                    raise InvalidNoteType("the front template must not be empty")
                if answer_mode == "typed" and note_type.kind != "basic":
                    raise InvalidNoteType(
                        "typed answers are only available for basic card types"
                    )
            cleaned.append(replace(edit, name=name))

        if note_type.kind in ("cloze", "image_occlusion"):
            if len(cleaned) != 1 or not seen_originals:
                raise InvalidNoteType(
                    f"{note_type.kind.replace('_', ' ')} note types have exactly "
                    "one, non-removable card type"
                )
            return tuple(cleaned)
        # A template absent from the submitted list is removed; the Cards
        # window always sends the complete list.
        return tuple(cleaned)

    @classmethod
    def _validate_template_source(
        cls,
        source: str,
        *,
        is_front: bool,
        field_names: set[str],
        field_based_mc: bool,
        virtual_counts: dict[str, int],
    ) -> int:
        """Validate one template side and return its typed-box count."""
        try:
            nodes = parse_template(source, strict=True)
        except TemplateSyntaxError as exc:
            raise InvalidNoteType(str(exc)) from exc

        def check_name(name: str, *, conditional: bool) -> None:
            if name in field_names or name in SPECIAL_FIELDS:
                return
            if field_based_mc and name in (
                CHOICES_TOKEN,
                CORRECT_ANSWERS_TOKEN,
            ):
                if conditional:
                    raise InvalidNoteType(
                        f"{{{{{name}}}}} cannot be used as a condition"
                    )
                if name == CORRECT_ANSWERS_TOKEN and is_front:
                    raise InvalidNoteType(
                        "the front template cannot use {{correct_answers}}"
                    )
                virtual_counts[name] = virtual_counts.get(name, 0) + 1
                if virtual_counts[name] > 1:
                    raise InvalidNoteType(
                        f"the template may use {{{{{name}}}}} only once"
                    )
                return
            raise InvalidNoteType(
                f"template references unknown field {name!r}"
            )

        typed = 0
        for node in walk_nodes(nodes):
            if isinstance(node, Conditional):
                check_name(node.name, conditional=True)
            elif isinstance(node, Filter):
                if node.name == "type":
                    typed += 1
                if node.name == "tag":
                    if not node.argument:
                        raise InvalidNoteType(
                            "the tag: filter needs a tag prefix"
                        )
                    continue
                if (
                    node.argument not in field_names
                    and node.argument not in SPECIAL_FIELDS
                ):
                    raise InvalidNoteType(
                        f"template references unknown field {node.argument!r}"
                    )
            elif isinstance(node, Name):
                check_name(node.name, conditional=False)
        return typed

    @staticmethod
    def _template_base_render(note_type: NoteType) -> Mapping[str, Any]:
        """The render document a newly added card type starts from.

        A new Multiple Choice card type inherits the field-based marker from the
        note type's existing MC template instead of falling into the legacy
        option-row path.
        """
        if note_type.kind == "multiple_choice":
            spec = choice_spec(note_type)
            if spec is not None:
                return {
                    "kind": "multiple_choice",
                    "choice_fields": list(spec.fields),
                    "correct_field": spec.correct_field,
                }
        return {"kind": note_type.kind}

    @classmethod
    def _template_render(
        cls,
        edit: NoteTypeTemplateEdit,
        base_render: Mapping[str, Any],
        note_type_kind: str,
    ) -> Mapping[str, Any]:
        kind = str(base_render.get("kind", note_type_kind))
        if kind in ("cloze", "image_occlusion"):
            structural_render = dict(base_render)
            if edit.css is not None:
                structural_render["css"] = edit.css
            return structural_render
        render: dict[str, Any] = {"kind": kind}
        if edit.question is not None:
            render["question"] = edit.question
        elif "question" in base_render:
            render["question"] = base_render["question"]
        if edit.answer is not None:
            render["answer"] = edit.answer
        elif "answer" in base_render:
            render["answer"] = base_render["answer"]
        elif kind == "multiple_choice":
            render["answer"] = ""
        if edit.requires_field:
            render["requires_field"] = edit.requires_field
        if kind == "basic" and edit.answer_mode:
            render["answer_mode"] = edit.answer_mode
        if edit.css is not None:
            render["css"] = edit.css
        elif "css" in base_render:
            render["css"] = base_render["css"]
        if kind == "multiple_choice":
            # The choice-slot marker is structural, not part of the front/back
            # text the Cards window edits, so it must survive a template save.
            choice_fields = base_render.get("choice_fields")
            if isinstance(choice_fields, list):
                render["choice_fields"] = list(choice_fields)
            correct_field = base_render.get("correct_field")
            if isinstance(correct_field, str):
                render["correct_field"] = correct_field
        return render

    def _rehash_note_type_notes(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_type_id: UUID,
        note_type_key: str,
        now: datetime,
    ) -> None:
        """Refresh hashes when a built-in materializes under a new key."""
        for chunk in uow.notes.iter_for_note_type(user_id, note_type_id):
            live = [note for note in chunk if note.deleted_at is None]
            if not live:
                continue
            tags_by_note = uow.tags.list_for_notes(
                user_id, [note.id for note in live]
            )
            updates: list[Note] = []
            for note in live:
                values = dict(note.fields)
                tags = tags_by_note.get(note.id, ())
                content_hash = note_content_hash(note_type_key, values, tags)
                revision = note.revision + (
                    1 if content_hash != note.content_hash else 0
                )
                if content_hash == note.content_hash:
                    continue
                updates.append(
                    replace(
                        note,
                        content_hash=content_hash,
                        revision=revision,
                        updated_at=now,
                    )
                )
            uow.notes.save_many(user_id, updates)

    def _materialize_note_type(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_type: NoteType,
        now: datetime,
        *,
        rehash: bool = True,
    ) -> NoteType:
        """Copy a shared built-in into a user-owned note type (ADR 0032)."""
        clone = NoteType(
            id=uuid4(),
            user_id=user_id,
            key=custom_note_type_key(note_type.name, uuid4().hex[:8]),
            name=note_type.name,
            schema_version=note_type.schema_version,
            fields=note_type.fields,
            templates=tuple(
                CardTemplate(
                    id=uuid4(),
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=dict(template.render),
                )
                for template in note_type.templates
            ),
            latex_header=note_type.latex_header,
            latex_footer=note_type.latex_footer,
            latex_svg=note_type.latex_svg,
            sort_field_ordinal=note_type.sort_field_ordinal,
            allows_multiple_correct=note_type.allows_multiple_correct,
            quick_add=note_type.quick_add,
        )
        uow.note_types.add(clone, now=now)
        if rehash:
            self._rehash_note_type_notes(
                uow, user_id, note_type.id, clone.key, now
            )
        uow.notes.reassign_note_type(user_id, note_type.id, clone.id)
        for original, copied in zip(note_type.templates, clone.templates, strict=True):
            uow.card_definitions.reassign_template(user_id, original.id, copied.id)
        uow.note_types.hide(user_id, note_type.id, now=now)
        return clone

    @staticmethod
    def _check_note_type_name(
        uow: ContentUnitOfWork,
        user_id: UserId,
        name: str,
        *,
        exclude_id: UUID | None = None,
        reuse_reserved_name: bool = False,
    ) -> None:
        """Visible names are duplicates; hidden rows reserve their name.

        A hidden note type still owns its deleted notes' history (and is
        exported with the library), so reusing its name needs an explicit
        confirmation; imports avoid the conflict by auto-suffixing instead.
        """
        visible = uow.note_types.list_for_user(user_id)
        visible_ids = {note_type.id for note_type in visible}
        if any(
            note_type.id != exclude_id
            and note_type.name.casefold() == name.casefold()
            for note_type in visible
        ):
            raise DuplicateNoteType(name)
        if reuse_reserved_name:
            return
        hidden = next(
            (
                note_type
                for note_type in uow.note_types.list_for_user(
                    user_id, include_hidden=True
                )
                if note_type.id not in visible_ids
                and note_type.name.casefold() == name.casefold()
            ),
            None,
        )
        if hidden is not None:
            deleted_notes = uow.note_types.count_notes(
                user_id, hidden.id, include_deleted=True
            )
            if not hidden.is_builtin and deleted_notes == 0:
                # Orphaned tombstone from a purge that predates cleanup: it
                # preserves nothing, so free the name and remove it.
                uow.note_types.delete(hidden.id)
                return
            raise ReservedNoteTypeName(
                name,
                deleted_notes=deleted_notes,
                builtin=hidden.is_builtin,
            )

    @staticmethod
    def _clean_note_type_name(name: str) -> str:
        cleaned = name.strip()
        if not cleaned:
            raise InvalidNoteType("note type name must not be empty")
        if len(cleaned) > 100:
            raise InvalidNoteType("note type name must be at most 100 characters")
        return cleaned

    # -- decks -------------------------------------------------------------

    def _require_deck(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        deck_id: UUID,
    ) -> Deck:
        deck = uow.decks.get(user_id, deck_id)
        if deck is None or deck.deleted_at is not None:
            raise DeckNotFound(deck_id)
        return deck

    def _require_preset(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        preset_id: UUID,
    ) -> SchedulingPreset:
        preset = uow.presets.get(user_id, PresetId(preset_id))
        if preset is None:
            raise PresetNotFound(preset_id)
        return preset

    def list_decks(self, user_id: UserId) -> Sequence[Deck]:
        with self._uow() as uow:
            return tuple(uow.decks.list_for_user(user_id))

    def deck_paths(self, user_id: UserId) -> dict[UUID, str]:
        """Resolve every deck's ``Parent::Child`` path in one read."""
        with self._uow() as uow:
            return deck_paths(tuple(uow.decks.list_for_user(user_id)))

    def default_preset_id(self, user_id: UserId) -> UUID:
        with self._uow() as uow:
            settings = uow.settings.get(user_id)
            if settings is not None and settings.default_preset_id is not None:
                return settings.default_preset_id
            presets = uow.presets.list_for_user(user_id)
            if not presets:
                raise InvalidDeck("the library has no scheduling preset")
            return presets[0].id

    def ensure_deck_path(
        self,
        user_id: UserId,
        path: str,
        *,
        preset_id: UUID | None = None,
    ) -> UUID:
        """Return the leaf deck for ``Parent::Child``, creating missing parts."""
        parts = [part.strip() for part in path.split("::") if part.strip()]
        if not parts:
            raise InvalidDeck("deck path must not be empty")
        resolved_preset = preset_id or self.default_preset_id(user_id)
        parent_id: UUID | None = None
        leaf_id: UUID | None = None
        for name in parts:
            decks = self.list_decks(user_id)
            found = next(
                (
                    deck
                    for deck in decks
                    if deck.parent_id == parent_id and deck.name == name
                ),
                None,
            )
            if found is None:
                found = self.create_deck(
                    user_id,
                    name=name,
                    preset_id=resolved_preset,
                    parent_id=parent_id,
                )
            parent_id = found.id
            leaf_id = found.id
        if leaf_id is None:  # pragma: no cover - guarded above
            raise InvalidDeck("deck path must not be empty")
        return leaf_id

    def resolve_deck_path(self, user_id: UserId, path: str) -> UUID:
        """Resolve an existing ``Parent::Child`` path without creating decks."""
        paths = self.deck_paths(user_id)
        matches = [
            deck_id for deck_id, value in paths.items() if value == path
        ]
        if not matches:
            raise InvalidDeck(f"Unknown deck {path!r}.")
        if len(matches) > 1:
            raise InvalidDeck(f"Deck path {path!r} is ambiguous.")
        return matches[0]

    def ensure_deck_path_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        path: str,
        *,
        preset_id: UUID | None = None,
    ) -> UUID:
        """Like :meth:`ensure_deck_path`, inside a caller-owned transaction."""
        parts = [part.strip() for part in path.split("::") if part.strip()]
        if not parts:
            raise InvalidDeck("deck path must not be empty")
        resolved_preset = preset_id
        if resolved_preset is None:
            settings = uow.settings.get(user_id)
            if settings is not None and settings.default_preset_id is not None:
                resolved_preset = settings.default_preset_id
            else:
                presets = uow.presets.list_for_user(user_id)
                if not presets:
                    raise InvalidDeck("the library has no scheduling preset")
                resolved_preset = presets[0].id
        parent_id: UUID | None = None
        leaf_id: UUID | None = None
        for name in parts:
            decks = uow.decks.list_for_user(user_id)
            found = next(
                (
                    deck
                    for deck in decks
                    if deck.parent_id == parent_id and deck.name == name
                ),
                None,
            )
            if found is None:
                found = self.create_deck_in_uow(
                    uow,
                    user_id,
                    name=name,
                    preset_id=resolved_preset,
                    parent_id=parent_id,
                )
            parent_id = found.id
            leaf_id = found.id
        if leaf_id is None:  # pragma: no cover - guarded above
            raise InvalidDeck("deck path must not be empty")
        return leaf_id

    def deck_counts(self, user_id: UserId) -> Sequence[DeckCounts]:
        with self._uow() as uow:
            now, today, calendar = self._browser_day_in(uow, user_id)
            rows = uow.card_definitions.deck_state_counts(
                user_id,
                due_before=_study_day_start(calendar, now, 1),
                today=today,
            )
        return tuple(
            DeckCounts(
                deck_id=deck_id,
                new=new,
                learn=learn,
                due=due,
                total=total,
                mature=mature,
                young=young,
            )
            for deck_id, new, learn, due, total, mature, young in rows
        )

    def create_deck(
        self,
        user_id: UserId,
        *,
        name: str,
        preset_id: UUID,
        parent_id: UUID | None = None,
        retention_override: float | None = None,
        branch_importance_tenths: int = 50,
        new_per_day: int | None = None,
        reviews_per_day: int | None = None,
        position: int | None = None,
    ) -> Deck:
        now = self._clock.now_utc()
        branch_importance_tenths = _validate_branch_importance(
            branch_importance_tenths
        )
        with self._uow() as uow:
            self._require_preset(uow, user_id, preset_id)
            if parent_id is not None:
                self._require_deck(uow, user_id, parent_id)
            resolved_position = (
                position
                if position is not None
                else uow.decks.max_position(user_id, parent_id) + 1
            )
            deck = Deck(
                id=uuid4(),
                user_id=user_id,
                parent_id=parent_id,
                name=name,
                preset_id=preset_id,
                retention_override=retention_override,
                branch_importance_tenths=branch_importance_tenths,
                new_per_day=new_per_day,
                reviews_per_day=reviews_per_day,
                position=resolved_position,
                created_at=now,
                updated_at=now,
            )
            uow.decks.add(user_id, deck)
            uow.commit()
            return deck

    def update_deck(
        self,
        user_id: UserId,
        deck_id: UUID,
        *,
        name: str | None = None,
        preset_id: UUID | None = None,
        parent_id: UUID | None = None,
        change_parent: bool = False,
        retention_override: float | None = None,
        change_retention: bool = False,
        branch_importance_tenths: int | None = None,
        new_per_day: int | None = None,
        change_new_per_day: bool = False,
        reviews_per_day: int | None = None,
        change_reviews_per_day: bool = False,
        position: int | None = None,
    ) -> Deck:
        now = self._clock.now_utc()
        with self._uow() as uow:
            deck = self._require_deck(uow, user_id, deck_id)
            if preset_id is not None:
                self._require_preset(uow, user_id, preset_id)
            if change_parent:
                if parent_id == deck_id:
                    raise InvalidDeck("a deck cannot be its own parent")
                if parent_id is not None:
                    self._require_deck(uow, user_id, parent_id)
                    ancestors = uow.decks.list_ancestors(user_id, parent_id)
                    if any(candidate.id == deck_id for candidate in ancestors):
                        raise InvalidDeck("a deck cannot move under its own descendant")
            if position is not None and position < 0:
                raise InvalidDeck("deck position must be non-negative")
            if branch_importance_tenths is not None:
                branch_importance_tenths = _validate_branch_importance(
                    branch_importance_tenths
                )
            updated = replace(
                deck,
                name=name if name is not None else deck.name,
                preset_id=preset_id if preset_id is not None else deck.preset_id,
                parent_id=parent_id if change_parent else deck.parent_id,
                retention_override=(
                    retention_override if change_retention else deck.retention_override
                ),
                branch_importance_tenths=(
                    branch_importance_tenths
                    if branch_importance_tenths is not None
                    else deck.branch_importance_tenths
                ),
                new_per_day=(
                    new_per_day if change_new_per_day else deck.new_per_day
                ),
                reviews_per_day=(
                    reviews_per_day if change_reviews_per_day else deck.reviews_per_day
                ),
                position=position if position is not None else deck.position,
                updated_at=now,
            )
            uow.decks.save(user_id, updated)
            if name is not None or change_parent or change_retention:
                uow.notes.rebuild_search_index(user_id)
            uow.commit()
            return updated

    def move_deck(
        self,
        user_id: UserId,
        deck_id: UUID,
        *,
        parent_id: UUID | None,
        position: int,
    ) -> Deck:
        if position < 0:
            raise InvalidDeck("deck position must be non-negative")
        now = self._clock.now_utc()
        with self._uow() as uow:
            deck = self._require_deck(uow, user_id, deck_id)
            if parent_id == deck_id:
                raise InvalidDeck("a deck cannot be its own parent")
            if parent_id is not None:
                self._require_deck(uow, user_id, parent_id)
                ancestors = uow.decks.list_ancestors(user_id, parent_id)
                if any(candidate.id == deck_id for candidate in ancestors):
                    raise InvalidDeck("a deck cannot move under its own descendant")
            all_decks = list(uow.decks.list_for_user(user_id))

            def ordered(target_parent: UUID | None) -> list[Deck]:
                return sorted(
                    (
                        candidate
                        for candidate in all_decks
                        if candidate.parent_id == target_parent
                        and candidate.id != deck_id
                    ),
                    key=lambda candidate: (candidate.position, candidate.name),
                )

            target = ordered(parent_id)
            index = min(position, len(target))
            moved = replace(
                deck,
                parent_id=parent_id,
                position=index,
                updated_at=now,
            )
            target.insert(index, moved)
            for sibling_index, sibling in enumerate(target):
                updated = replace(sibling, position=sibling_index)
                uow.decks.save(user_id, updated)
                if sibling.id == deck_id:
                    moved = updated

            if deck.parent_id != parent_id:
                for sibling_index, sibling in enumerate(ordered(deck.parent_id)):
                    if sibling.position != sibling_index:
                        uow.decks.save(
                            user_id,
                            replace(sibling, position=sibling_index),
                        )
            uow.commit()
            return moved

    def delete_deck(self, user_id: UserId, deck_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            deck = self._require_deck(uow, user_id, deck_id)
            if uow.decks.count_active_children(user_id, deck_id):
                raise DeckHasChildren(deck_id)
            if uow.notes.list_for_user(user_id, deck_id=deck_id, limit=1):
                raise DeckHasNotes(deck_id)
            uow.decks.save(user_id, replace(deck, deleted_at=now, updated_at=now))
            uow.commit()
        self._defaults_ready.discard(user_id)

    # -- notes -------------------------------------------------------------

    def _validate_fields(
        self,
        note_type: NoteType,
        fields: Mapping[str, str],
    ) -> dict[str, str]:
        return validate_note_fields(note_type, fields)

    def _generation_specs(
        self,
        note_type: NoteType,
        fields: Mapping[str, str],
        *,
        tags: Sequence[str] = (),
        allow_empty: bool = False,
    ) -> tuple[tuple[str, int], ...]:
        """One (template key, ordinal) per card the note type calls for."""
        return generation_specs(
            note_type, fields, tags=tags, allow_empty=allow_empty
        )

    def _validated_options(
        self,
        options: Sequence[NoteOptionInput],
    ) -> tuple[NoteOptionInput, ...]:
        if not 2 <= len(options) <= _MAX_OPTION_POSITIONS:
            raise InvalidNote("multiple-choice notes need 2 to 8 options")
        cleaned: list[NoteOptionInput] = []
        seen: set[str] = set()
        correct = 0
        for option in options:
            text = option.text.strip()
            if not text:
                raise InvalidNote("option text must not be empty")
            key = text.casefold()
            if key in seen:
                raise InvalidNote("option text must be unique")
            seen.add(key)
            if option.is_correct:
                correct += 1
            cleaned.append(
                NoteOptionInput(
                    text=text,
                    is_correct=option.is_correct,
                    option_id=option.option_id,
                )
            )
        if correct == 0:
            raise InvalidNote("at least one option must be correct")
        return tuple(cleaned)

    def _create_generated_card(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        template: CardTemplate,
        ordinal: int,
        preset_id: UUID,
        now: datetime,
        retention_override: float | None = None,
    ) -> CardDefinition:
        card = Card.new(user_id, PresetId(preset_id), now)
        if retention_override is not None:
            card = replace(card, retention_override=retention_override)
        uow.cards.add(user_id, card)
        definition = CardDefinition(
            id=uuid4(),
            user_id=user_id,
            note_id=note_id,
            template_id=template.id,
            template_key=template.key,
            fsrs_card_id=CardId(card.id),
            ordinal=ordinal,
            created_at=now,
            updated_at=now,
        )
        uow.card_definitions.add(user_id, definition)
        return definition

    def unit_of_work(self) -> ContentUnitOfWork:
        """Open a unit of work the caller owns (bulk import, previews)."""
        return self._uow()

    def create_note(
        self,
        user_id: UserId,
        command: CreateNoteCommand,
    ) -> NoteView:
        _validate_importance_tier(command.importance_tier)
        _validate_retention_override(command.retention_override)
        now = self._clock.now_utc()
        with self._uow() as uow:
            note_id = self.create_note_in_uow(
                uow,
                user_id,
                command,
                now=now,
            )
            uow.commit()
        return self.get_note(user_id, note_id)

    def create_note_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        command: CreateNoteCommand,
        *,
        now: datetime | None = None,
    ) -> UUID:
        """Create one note without committing; the caller owns the transaction."""
        return self.create_note_with_summary_in_uow(
            uow,
            user_id,
            command,
            now=now,
        ).note_id

    def create_note_with_summary_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        command: CreateNoteCommand,
        *,
        now: datetime | None = None,
    ) -> CreatedNote:
        """Create one note and report what was written without re-reading it."""
        _validate_importance_tier(command.importance_tier)
        _validate_retention_override(command.retention_override)
        prepared = self._prepare_note(uow, user_id, command)
        return self._create_prepared_note(
            uow,
            user_id,
            prepared,
            command,
            now or self._clock.now_utc(),
        )

    def preview_note(
        self,
        user_id: UserId,
        command: CreateNoteCommand,
    ) -> NoteProposalPreview:
        """Validate a note draft and report duplicates without writing."""
        with self._uow() as uow:
            return self.preview_note_in_uow(uow, user_id, command)

    def preview_note_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        command: CreateNoteCommand,
    ) -> NoteProposalPreview:
        _validate_importance_tier(command.importance_tier)
        _validate_retention_override(command.retention_override)
        prepared = self._prepare_note(uow, user_id, command)
        duplicate = uow.notes.find_by_content_hash(
            user_id,
            prepared.note_type.key,
            prepared.content_hash,
        )
        return NoteProposalPreview(
            note_type_id=prepared.note_type.id,
            note_type_key=prepared.note_type.key,
            deck_id=prepared.deck.id,
            fields=dict(prepared.values),
            tags=prepared.tag_names,
            content_hash=prepared.content_hash,
            card_count=len(prepared.specs),
            duplicate_note_id=duplicate.id if duplicate is not None else None,
        )

    def create_notes_batch(
        self,
        user_id: UserId,
        commands: Sequence[CreateNoteCommand],
    ) -> tuple[NoteView, ...]:
        """Create a set of notes atomically and return their views."""
        for command in commands:
            _validate_importance_tier(command.importance_tier)
            _validate_retention_override(command.retention_override)
        with self._uow() as uow:
            note_ids = self.create_notes_in_uow(uow, user_id, commands)
            uow.commit()
        return tuple(self.get_note(user_id, note_id) for note_id in note_ids)

    def create_notes_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        commands: Sequence[CreateNoteCommand],
    ) -> tuple[UUID, ...]:
        """Validate every note before writing any, without committing.

        The caller owns the transaction, so a proposal batch and its status
        change commit or roll back together.
        """
        for command in commands:
            _validate_importance_tier(command.importance_tier)
            _validate_retention_override(command.retention_override)
        prepared = [self._prepare_note(uow, user_id, command) for command in commands]
        now = self._clock.now_utc()
        return tuple(
            self._create_prepared_note(uow, user_id, item, command, now).note_id
            for item, command in zip(prepared, commands, strict=True)
        )

    def _prepare_note(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        command: CreateNoteCommand,
    ) -> _PreparedNote:
        note_type = uow.note_types.get_by_key(user_id, command.note_type_key)
        if note_type is None:
            raise NoteTypeNotFound(command.note_type_key)
        deck = self._require_deck(uow, user_id, command.deck_id)
        values = self._validate_fields(note_type, command.fields)
        spec = choice_spec(note_type)
        derived: tuple[DerivedOption, ...] = ()
        options: tuple[NoteOptionInput, ...] = ()
        if spec is not None:
            if command.options:
                raise InvalidNote(
                    "field-based multiple-choice notes author their choices in fields"
                )
            if command.strict_choices:
                derived = derive_options(note_type, values, spec, strict=True)
                values = normalize_fields(note_type, values)
            else:
                values = normalize_fields(note_type, values)
                derived = derive_options(note_type, values, spec)
        elif note_type.supports_options:
            options = self._validated_options(command.options)
            if any(option.option_id is not None for option in options):
                raise InvalidNote("new options must not carry ids")
        elif command.options:
            raise InvalidNote("only multiple-choice notes carry options")
        tag_names = normalize_note_tags(command.tags)
        specs = self._generation_specs(note_type, values, tags=tag_names)
        return _PreparedNote(
            note_type=note_type,
            deck=deck,
            values=values,
            derived=derived,
            options=options,
            specs=specs,
            tag_names=tag_names,
            content_hash=note_content_hash(note_type.key, values, tag_names),
        )

    def _create_prepared_note(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        prepared: _PreparedNote,
        command: CreateNoteCommand,
        now: datetime,
    ) -> CreatedNote:
        note_type = prepared.note_type
        tag_pairs = uow.tags.ensure(user_id, prepared.tag_names, now=now)
        note_id = uuid4()
        guid = normalize_guid(command.guid)
        note = Note(
            id=note_id,
            guid=guid,
            user_id=user_id,
            note_type_id=note_type.id,
            note_type_key=note_type.key,
            deck_id=prepared.deck.id,
            fields=prepared.values,
            content_hash=prepared.content_hash,
            revision=1,
            created_at=now,
            updated_at=now,
            importance=command.importance_tier,
        )
        uow.notes.add(user_id, note)
        uow.tags.set_for_note(
            user_id,
            note_id,
            [tag_id for _name, tag_id in tag_pairs],
            replace=False,
            names=prepared.tag_names,
        )
        if choice_spec(note_type) is not None:
            self._sync_field_options(uow, user_id, note_id, prepared.derived, now)
        elif note_type.supports_options:
            for position, option in enumerate(prepared.options):
                uow.options.add(
                    user_id,
                    NoteOption(
                        id=uuid4(),
                        user_id=user_id,
                        note_id=note_id,
                        position=position,
                        text=option.text,
                        is_correct=option.is_correct,
                        created_at=now,
                        updated_at=now,
                    ),
                )
        for template_key, ordinal in prepared.specs:
            template = note_type.template(template_key)
            self._create_generated_card(
                uow,
                user_id,
                note_id,
                template,
                ordinal,
                prepared.deck.preset_id,
                now,
                command.retention_override,
            )
        return CreatedNote(
            note_id=note_id,
            guid=guid,
            note_type_key=note_type.key,
            deck_id=prepared.deck.id,
            fields=dict(prepared.values),
            tags=prepared.tag_names,
            importance_tiers=(command.importance_tier,) * len(prepared.specs),
            retentions=(command.retention_override,) * len(prepared.specs),
            content_hash=prepared.content_hash,
            revision=1,
            created_at=now,
        )

    def delete_note_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        *,
        now: datetime | None = None,
        reason: str = USER,
        batch_id: UUID | None = None,
    ) -> None:
        """Soft-delete a note and its cards without committing.

        Only ``reason=USER`` deletes appear in the content Recycle Bin. The
        caller may pass one batch id so a note and the cards deleted with it can
        be restored together.
        """
        stamp = now or self._clock.now_utc()
        batch = (
            batch_id
            if reason == USER and batch_id is not None
            else (new_deletion_batch() if reason == USER else None)
        )
        note = uow.notes.get(user_id, note_id)
        if note is None:
            raise NoteNotFound(note_id)
        for definition in uow.card_definitions.list_active_for_note(user_id, note_id):
            uow.card_definitions.save(
                user_id,
                replace(
                    definition,
                    deleted_at=stamp,
                    deleted_reason=reason,
                    deletion_batch_id=batch,
                    updated_at=stamp,
                ),
            )
        uow.notes.save(
            user_id,
            replace(
                note,
                deleted_at=stamp,
                deleted_reason=reason,
                deletion_batch_id=batch,
                updated_at=stamp,
            ),
        )

    def _clear_options(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        now: datetime,
    ) -> None:
        for option in uow.options.list_for_note(user_id, note_id):
            uow.options.save(
                user_id,
                replace(option, deleted_at=now, updated_at=now),
            )

    def _sync_field_options(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        options: Sequence[DerivedOption],
        now: datetime,
    ) -> None:
        """Mirror field-based choices onto one ``note_options`` row per slot.

        Positions are the choice-slot indexes (never compacted), so an option
        keeps its identity while the note lives and a refilled slot revives its
        old row. Rows are written only when text/correctness/deletion changes,
        so a no-op save does not invalidate unserved presentations.
        """
        existing = {
            option.position: option
            for option in uow.options.list_for_note(
                user_id,
                note_id,
                include_deleted=True,
            )
        }
        desired = {
            option.slot: (option.text, option.is_correct) for option in options
        }
        for slot, (text, is_correct) in desired.items():
            row = existing.get(slot)
            if row is None:
                uow.options.add(
                    user_id,
                    NoteOption(
                        id=uuid4(),
                        user_id=user_id,
                        note_id=note_id,
                        position=slot,
                        text=text,
                        is_correct=is_correct,
                        created_at=now,
                        updated_at=now,
                    ),
                )
                continue
            if (
                row.deleted_at is None
                and row.text == text
                and row.is_correct == is_correct
            ):
                continue
            uow.options.save(
                user_id,
                replace(
                    row,
                    text=text,
                    is_correct=is_correct,
                    deleted_at=None,
                    updated_at=now,
                ),
            )
        for slot, row in existing.items():
            if slot not in desired and row.deleted_at is None:
                uow.options.save(
                    user_id,
                    replace(row, deleted_at=now, updated_at=now),
                )

    def _replace_options(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        inputs: Sequence[NoteOptionInput],
        now: datetime,
    ) -> None:
        cleaned = self._validated_options(inputs)
        all_options = uow.options.list_for_note(
            user_id,
            note_id,
            include_deleted=True,
        )
        active = [option for option in all_options if option.deleted_at is None]
        active_by_id = {option.id: option for option in active}
        used_positions = {option.position for option in all_options}
        free_positions = [
            position
            for position in range(_MAX_OPTION_POSITIONS)
            if position not in used_positions
        ]
        kept: set[UUID] = set()
        for option_input in cleaned:
            if option_input.option_id is not None:
                existing = active_by_id.get(option_input.option_id)
                if existing is None:
                    raise InvalidNote("option does not belong to this note")
                uow.options.save(
                    user_id,
                    replace(
                        existing,
                        text=option_input.text,
                        is_correct=option_input.is_correct,
                        updated_at=now,
                    ),
                )
                kept.add(existing.id)
            else:
                if not free_positions:
                    raise InvalidNote("no option positions remain (hard cap is 8)")
                position = free_positions.pop(0)
                option = NoteOption(
                    id=uuid4(),
                    user_id=user_id,
                    note_id=note_id,
                    position=position,
                    text=option_input.text,
                    is_correct=option_input.is_correct,
                    created_at=now,
                    updated_at=now,
                )
                uow.options.add(user_id, option)
                kept.add(option.id)
        for option in active:
            if option.id not in kept:
                uow.options.save(
                    user_id,
                    replace(option, deleted_at=now, updated_at=now),
                )

    def _sync_cards(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
        note_type: NoteType,
        specs: Sequence[tuple[str, int]],
        *,
        preset_id: UUID,
        now: datetime,
        retention_override: float | None = None,
        apply_retention: bool = False,
        existing: Sequence[CardDefinition] | None = None,
        cards_by_id: Mapping[CardId, Card] | None = None,
        pending_deletes: list[CardDefinition] | None = None,
    ) -> None:
        active = (
            list(existing)
            if existing is not None
            else list(uow.card_definitions.list_active_for_note(user_id, note.id))
        )
        by_key = {
            (definition.template_key, definition.ordinal): definition
            for definition in active
        }
        deleted_candidates: list[CardDefinition] | None = None
        deleted_names: Mapping[UUID, str] = {}
        kept: set[UUID] = set()
        for template_key, ordinal in specs:
            template = note_type.template(template_key)
            current = by_key.get((template_key, ordinal))
            if current is None:
                if deleted_candidates is None:
                    deleted_candidates = sorted(
                        (
                            definition
                            for definition in uow.card_definitions.list_for_note(
                                user_id,
                                note.id,
                                include_deleted=True,
                            )
                            if definition.deleted_at is not None
                            and definition.deleted_reason not in (USER, UNDO)
                        ),
                        key=lambda definition: (
                            definition.updated_at,
                            str(definition.id),
                        ),
                        reverse=True,
                    )
                    deleted_names = (
                        uow.card_definitions.template_names_for_note(
                            user_id, note.id
                        )
                    )
                deleted = _take_deleted_binding(
                    deleted_candidates,
                    deleted_names,
                    template_key=template_key,
                    template_name=template.name,
                    ordinal=ordinal,
                )
                if deleted is None:
                    self._create_generated_card(
                        uow,
                        user_id,
                        note.id,
                        template,
                        ordinal,
                        preset_id,
                        now,
                        retention_override,
                    )
                    continue
                # The same template generated this card before. Reactivating
                # the binding keeps the card id, due date, and FSRS state
                # instead of minting a fresh card.
                current = replace(
                    deleted,
                    template_id=template.id,
                    template_key=template.key,
                    ordinal=ordinal,
                    deleted_at=None,
                    deleted_reason=None,
                    deletion_batch_id=None,
                    updated_at=now,
                )
                uow.card_definitions.save(user_id, current)
            kept.add(current.id)
            card = (
                cards_by_id.get(current.fsrs_card_id)
                if cards_by_id is not None
                else None
            )
            if card is None:
                card = uow.cards.get(user_id, current.fsrs_card_id)
            if card is not None:
                updated_card = card
                if card.preset_id != preset_id:
                    updated_card = replace(
                        updated_card,
                        preset_id=PresetId(preset_id),
                    )
                if (
                    apply_retention
                    and updated_card.retention_override != retention_override
                ):
                    updated_card = replace(
                        updated_card,
                        retention_override=retention_override,
                    )
                if updated_card is not card:
                    uow.cards.save(
                        user_id,
                        replace(updated_card, updated_at=now),
                        expected_version=card.version,
                    )
        removed = [
            replace(
                definition,
                deleted_at=now,
                deleted_reason=SYSTEM,
                deletion_batch_id=None,
                updated_at=now,
            )
            for definition in active
            if definition.id not in kept
        ]
        if pending_deletes is not None:
            pending_deletes.extend(removed)
        else:
            uow.card_definitions.save_many(user_id, removed)

    def _validate_type_change(self, source: NoteType, target: NoteType) -> None:
        """Apply the directional note-type rules for a saved note.

        New notes may start on any type, but a saved Multiple Choice note may
        not leave the Multiple Choice family: a positional mapping would turn
        ordinary content into choice slots. Non-Multiple-Choice notes may still
        convert *to* Multiple Choice; the client warns because the positional
        mapping can move values into ``front``/``choice_1``.
        """
        if source.kind == "image_occlusion" or target.kind == "image_occlusion":
            raise InvalidNote(
                "Image Occlusion notes cannot change note type"
            )
        if source.kind == "multiple_choice" and target.kind != "multiple_choice":
            raise InvalidNote(
                "Multiple Choice notes can only change between Multiple Choice variants"
            )
        if (
            source.kind == "multiple_choice"
            and target.kind == "multiple_choice"
            and source.allows_multiple_correct
            and not target.allows_multiple_correct
        ):
            raise InvalidNote(
                "A multi-answer Multiple Choice note cannot change to a "
                "single-answer type"
            )

    def _converted_fields(
        self,
        source: NoteType,
        target: NoteType,
        existing: Mapping[str, str],
        provided: Mapping[str, str] | None,
    ) -> dict[str, str]:
        """Map a note's values onto another note type by field ordinal.

        The rule is positional, not name-based: target field *i* takes the
        source field *i* (in each type's declared field order). Extra target
        fields become empty and extra source values are dropped. When the
        caller supplies target fields explicitly (the editor does this on
        Save), those values win and omitted target fields are empty; unknown
        names are rejected.
        """
        if provided is not None:
            unknown = sorted(set(provided) - set(target.field_names))
            if unknown:
                raise InvalidNote(f"unknown fields: {', '.join(unknown)}")
            return {name: provided.get(name, "") for name in target.field_names}

        source_names = source.field_names
        values: dict[str, str] = {}
        for index, name in enumerate(target.field_names):
            values[name] = (
                existing.get(source_names[index], "")
                if index < len(source_names)
                else ""
            )
        return values

    def update_fields_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        *,
        fields: Mapping[str, str],
        expected_hash: str,
    ) -> tuple[bool, str]:
        """Rewrite a note's fields atomically with a content-hash CAS.

        Only field values change: note type, deck, tags, importance, and
        retention are untouched. Card generation and MC option rows are
        reconciled from the new fields. The caller owns the transaction.
        """
        note = uow.notes.get(user_id, note_id)
        if note is None:
            raise NoteNotFound(note_id)
        note_type = uow.note_types.get_by_key(user_id, note.note_type_key)
        if note_type is None:
            raise NoteTypeNotFound(note.note_type_key)
        if note_type.supports_options and choice_spec(note_type) is None:
            raise InvalidNote(
                "legacy option-row Multiple Choice rewrites are not supported"
            )
        values = self._validate_fields(note_type, fields)
        spec = choice_spec(note_type)
        derived: tuple[DerivedOption, ...] | None = None
        if spec is not None:
            values = normalize_fields(note_type, values)
            derived = derive_options(note_type, values, spec)
        tags = tuple(uow.tags.list_for_note(user_id, note_id))
        new_hash = note_content_hash(note_type.key, values, tags)
        if new_hash == note.content_hash:
            return False, new_hash
        now = self._clock.now_utc()
        deck = self._require_deck(uow, user_id, note.deck_id)
        if derived is not None:
            self._sync_field_options(uow, user_id, note_id, derived, now)
        specs = self._generation_specs(note_type, values, tags=tags)
        self._sync_cards(
            uow,
            user_id,
            note,
            note_type,
            specs,
            preset_id=deck.preset_id,
            now=now,
            retention_override=None,
            apply_retention=False,
        )
        updated = replace(
            note,
            fields=values,
            content_hash=new_hash,
            revision=note.revision + 1,
            updated_at=now,
        )
        if not uow.notes.save_if_hash(user_id, updated, expected_hash):
            raise ContentEditConflict(note_id)
        return True, new_hash

    def _convert_note_cards(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
        target: NoteType,
        values: Mapping[str, str],
        *,
        preset_id: UUID,
        now: datetime,
        command: UpdateNoteCommand,
    ) -> None:
        """Rebind a note's cards after a note-type change.

        Matched cards keep their FSRS state: the old binding is rebound to the
        target template, so due dates, memory state, suspension, flags, and
        review history all carry over. A soft-deleted binding from an earlier
        conversion is reactivated when it matches again. Cards the target adds
        beyond the old set start fresh. An unmatched active card is
        soft-deleted; its review history stays append-only and still counts for
        the live note.
        """
        definitions = list(
            uow.card_definitions.list_for_note(
                user_id,
                note.id,
                include_deleted=True,
            )
        )
        active = [
            definition
            for definition in definitions
            if definition.deleted_at is None
        ]
        cards_by_id = {
            definition.fsrs_card_id: uow.cards.get(
                user_id, definition.fsrs_card_id
            )
            for definition in definitions
        }
        retention = command.retention_override if command.change_retention else None
        if not command.change_retention:
            overrides: set[float] = set()
            for definition in active:
                card = cards_by_id.get(definition.fsrs_card_id)
                if card is not None and card.retention_override is not None:
                    overrides.add(card.retention_override)
            if len(overrides) == 1:
                retention = next(iter(overrides))
        tags = tuple(uow.tags.list_for_note(user_id, note.id))
        specs = self._generation_specs(target, values, tags=tags)
        source = uow.note_types.get_by_key(user_id, note.note_type_key)
        reusable = [
            definition
            for definition in definitions
            if definition.deleted_at is None
            or definition.deleted_reason not in (USER, UNDO)
        ]
        matches = {
            index: definition
            for index, definition in self._match_conversion_cards(
                reusable,
                specs,
                source=source,
                target=target,
            ).items()
            if cards_by_id.get(definition.fsrs_card_id) is not None
        }
        matched_specs = {
            definition.id: (target.template(specs[index][0]), specs[index][1])
            for index, definition in matches.items()
        }
        # Park every active binding first. Matched bindings are reactivated
        # with their target template below; doing this in two phases keeps
        # swaps (A -> B, B -> A) from tripping the active-binding unique index.
        for definition in definitions:
            if definition.deleted_at is not None:
                continue
            uow.card_definitions.save(
                user_id,
                replace(
                    definition,
                    deleted_at=now,
                    deleted_reason=SYSTEM,
                    deletion_batch_id=None,
                    updated_at=now,
                ),
            )
        for definition in definitions:
            target_spec = matched_specs.get(definition.id)
            if target_spec is None:
                continue
            template, ordinal = target_spec
            uow.card_definitions.save(
                user_id,
                replace(
                    definition,
                    template_id=template.id,
                    template_key=template.key,
                    ordinal=ordinal,
                    deleted_at=None,
                    deleted_reason=None,
                    deletion_batch_id=None,
                    updated_at=now,
                ),
            )
            card = cards_by_id[definition.fsrs_card_id]
            if card is None:  # pragma: no cover - guarded by ``matches``
                continue
            updated = card
            if updated.preset_id != preset_id:
                updated = replace(updated, preset_id=PresetId(preset_id))
            if (
                command.change_retention
                and updated.retention_override != command.retention_override
            ):
                updated = replace(
                    updated,
                    retention_override=command.retention_override,
                )
            if updated is not card:
                uow.cards.save(
                    user_id,
                    replace(updated, updated_at=now),
                    expected_version=card.version,
                )
        for index, (template_key, ordinal) in enumerate(specs):
            if index in matches:
                continue
            self._create_generated_card(
                uow,
                user_id,
                note.id,
                target.template(template_key),
                ordinal,
                preset_id,
                now,
                retention,
            )

    def _match_conversion_cards(
        self,
        definitions: Sequence[CardDefinition],
        specs: Sequence[tuple[str, int]],
        *,
        source: NoteType | None,
        target: NoteType,
    ) -> dict[int, CardDefinition]:
        """Pair old card bindings with the target's generated cards.

        Exact template-key matches win, then template-name matches, then the
        remaining *active* cards are paired in source/target order. A
        soft-deleted binding may match by key or name so a conversion back
        restores its scheduling; unmatched deleted bindings stay untouched.
        A Basic note converted to a one-card type keeps its primary card;
        adding a reverse template keeps the forward card and starts the
        reverse fresh.
        """
        source_templates = (
            {template.key: template for template in source.templates}
            if source is not None
            else {}
        )
        source_order = (
            {template.key: index for index, template in enumerate(source.templates)}
            if source is not None
            else {}
        )
        remaining = sorted(
            definitions,
            key=lambda definition: (
                definition.deleted_at is not None,
                source_order.get(definition.template_key, len(source_order)),
                definition.ordinal,
                str(definition.id),
            ),
        )
        matches: dict[int, CardDefinition] = {}

        def take(
            index: int,
            predicate: Callable[[CardDefinition], bool],
        ) -> None:
            for definition in remaining:
                if predicate(definition):
                    matches[index] = definition
                    remaining.remove(definition)
                    return

        for index, (template_key, ordinal) in enumerate(specs):
            def exact(
                definition: CardDefinition,
                key: str = template_key,
                value: int = ordinal,
            ) -> bool:
                return (
                    definition.template_key == key
                    and definition.ordinal == value
                )

            take(index, exact)
        for index, (template_key, ordinal) in enumerate(specs):
            if index in matches:
                continue
            target_name = target.template(template_key).name.casefold()

            def same_name(
                definition: CardDefinition,
                name: str = target_name,
                value: int = ordinal,
            ) -> bool:
                template = source_templates.get(definition.template_key)
                return (
                    template is not None
                    and template.name.casefold() == name
                    and definition.ordinal == value
                )

            take(index, same_name)
        active_remaining = [
            definition
            for definition in remaining
            if definition.deleted_at is None
        ]
        for index in range(len(specs)):
            if index in matches or not active_remaining:
                continue
            matches[index] = active_remaining.pop(0)
        return matches

    def update_note(
        self,
        user_id: UserId,
        note_id: UUID,
        command: UpdateNoteCommand,
    ) -> NoteView:
        now = self._clock.now_utc()
        with self._uow() as uow:
            view = self.update_note_in_uow(
                uow,
                user_id,
                note_id,
                command,
                now=now,
            )
            uow.commit()
        return view

    def update_note_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        command: UpdateNoteCommand,
        *,
        now: datetime | None = None,
    ) -> NoteView:
        """Update one note without committing; the caller owns the transaction."""
        updated = self.apply_note_update_in_uow(
            uow,
            user_id,
            note_id,
            command,
            now=now,
        )
        return self._note_view(uow, user_id, updated)

    def apply_note_update_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
        command: UpdateNoteCommand,
        *,
        now: datetime | None = None,
    ) -> Note:
        """Update one note without committing or reading it back."""
        now = now or self._clock.now_utc()
        note = uow.notes.get(user_id, note_id)
        if note is None:
            raise NoteNotFound(note_id)
        note_type = uow.note_types.get_by_key(user_id, note.note_type_key)
        if note_type is None:
            raise NoteTypeNotFound(note.note_type_key)

        target_type = note_type
        if (
            command.note_type_key is not None
            and command.note_type_key != note.note_type_key
        ):
            candidate = uow.note_types.get_by_key(
                user_id, command.note_type_key
            )
            if candidate is None:
                raise NoteTypeNotFound(command.note_type_key)
            target_type = candidate
        type_changed = target_type.id != note_type.id

        if type_changed:
            self._validate_type_change(note_type, target_type)
            values = self._validate_fields(
                target_type,
                self._converted_fields(
                    note_type, target_type, note.fields, command.fields
                ),
            )
        else:
            values = (
                self._validate_fields(note_type, command.fields)
                if command.fields is not None
                else dict(note.fields)
            )

        spec = choice_spec(target_type)
        derived: tuple[DerivedOption, ...] | None = None
        if spec is not None:
            if command.options:
                raise InvalidNote(
                    "field-based multiple-choice notes author their choices in fields"
                )
            if type_changed or command.fields is not None:
                values = normalize_fields(target_type, values)
                derived = derive_options(target_type, values, spec)

        new_preset_id: UUID | None = None
        deck_id = note.deck_id
        if command.deck_id is not None and command.deck_id != note.deck_id:
            deck = self._require_deck(uow, user_id, command.deck_id)
            deck_id = deck.id
            new_preset_id = deck.preset_id
        target_deck = self._require_deck(uow, user_id, deck_id)
        target_preset_id = (
            new_preset_id if new_preset_id is not None else target_deck.preset_id
        )

        if derived is not None:
            self._sync_field_options(uow, user_id, note_id, derived, now)
        elif command.options is not None:
            if not target_type.supports_options:
                raise InvalidNote("only multiple-choice notes carry options")
            self._replace_options(uow, user_id, note_id, command.options, now)
        elif type_changed and not target_type.supports_options:
            # Leaving a multiple-choice type must not leave the note's old
            # option rows active behind a card that no longer presents them.
            self._clear_options(uow, user_id, note_id, now)

        if command.tags is not None:
            final_tags = normalize_note_tags(command.tags)
            tag_pairs = uow.tags.ensure(user_id, final_tags, now=now)
            uow.tags.set_for_note(
                user_id,
                note_id,
                [tag_id for _name, tag_id in tag_pairs],
            )
            current_tags = final_tags
        else:
            current_tags = tuple(uow.tags.list_for_note(user_id, note_id))

        content_hash = note_content_hash(
            target_type.key,
            values,
            current_tags,
        )
        revision = note.revision + (
            1 if content_hash != note.content_hash else 0
        )

        importance_tier = _validate_importance_tier(command.importance_tier)
        if command.change_retention:
            _validate_retention_override(command.retention_override)

        if type_changed:
            self._convert_note_cards(
                uow,
                user_id,
                note,
                target_type,
                values,
                preset_id=target_preset_id,
                now=now,
                command=command,
            )
        else:
            specs = self._generation_specs(
                note_type, values, tags=current_tags
            )
            self._sync_cards(
                uow,
                user_id,
                note,
                note_type,
                specs,
                preset_id=target_preset_id,
                now=now,
                retention_override=command.retention_override,
                apply_retention=command.change_retention,
            )

        updated = replace(
            note,
            note_type_id=target_type.id,
            note_type_key=target_type.key,
            deck_id=deck_id,
            fields=values,
            content_hash=content_hash,
            revision=revision,
            updated_at=now,
            importance=(
                importance_tier if command.change_importance else note.importance
            ),
        )
        uow.notes.save(user_id, updated)
        return updated

    def _note_view(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
    ) -> NoteView:
        options = tuple(uow.options.list_for_note(user_id, note.id))
        definitions = uow.card_definitions.list_active_for_note(user_id, note.id)
        overrides = uow.importances.get_many(
            user_id,
            [definition.fsrs_card_id for definition in definitions],
        )
        cards: list[CardView] = []
        for definition in definitions:
            card = uow.cards.get(user_id, definition.fsrs_card_id)
            if card is None:
                continue
            resolution = resolve_importance(
                overrides.get(definition.fsrs_card_id),
                note.importance,
            )
            cards.append(
                CardView(
                    definition=definition,
                    card=card,
                    importance=resolution.tier,
                    importance_source=resolution.source,
                )
            )
        tags = uow.tags.list_for_note(user_id, note.id)
        return NoteView(
            note=replace(note, tags=tags),
            options=options,
            cards=tuple(cards),
            tags=tags,
        )

    def get_note(self, user_id: UserId, note_id: UUID) -> NoteView:
        with self._uow() as uow:
            return self.note_view_in_uow(uow, user_id, note_id)

    def note_view_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
    ) -> NoteView:
        note = uow.notes.get(user_id, note_id)
        if note is None:
            raise NoteNotFound(note_id)
        return self._note_view(uow, user_id, note)

    def list_notes(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        limit: int = 50,
        cursor: UUID | None = None,
    ) -> NotePage:
        if limit < 1:
            limit = 1
        if limit > 200:
            limit = 200
        with self._uow() as uow:
            cursor_value = None
            if cursor is not None:
                cursor_note = uow.notes.get(
                    user_id,
                    cursor,
                    include_deleted=True,
                )
                if cursor_note is None:
                    raise InvalidNote("invalid note cursor")
                cursor_value = (cursor_note.created_at, cursor_note.id)
            notes = uow.notes.list_for_user(
                user_id,
                deck_id=deck_id,
                limit=limit,
                cursor=cursor_value,
            )
            items = tuple(self._note_view(uow, user_id, note) for note in notes)
            next_cursor = notes[-1].id if len(notes) == limit else None
            return NotePage(items=items, next_cursor=next_cursor)

    def list_index_documents(
        self,
        user_id: UserId,
        *,
        cursor: UUID | None = None,
        limit: int = 100,
    ) -> tuple[tuple[NoteIndexDocument, ...], UUID | None]:
        """Page notes with the text, tags, and hash the retrieval index uses."""
        page = self.list_notes(user_id, limit=limit, cursor=cursor)
        with self._uow() as uow:
            note_types = {
                note_type.id: note_type
                for note_type in uow.note_types.list_for_user(
                    user_id,
                    include_hidden=True,
                )
            }
        docs = tuple(
            _index_document(
                view,
                note_types.get(view.note.note_type_id),
            )
            for view in page.items
        )
        return docs, page.next_cursor

    def get_index_document(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> NoteIndexDocument:
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            view = self._note_view(uow, user_id, note)
            note_type = uow.note_types.get(
                user_id,
                note.note_type_id,
                include_hidden=True,
            )
            return _index_document(view, note_type)

    def get_index_documents(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, NoteIndexDocument]:
        """Batch form of :meth:`get_index_document`.

        Retrieval ranks many neighbours and only needs the note, its tags, and
        its note type. Building a full ``NoteView`` (cards, importance, options)
        for each one costs several queries per hit; this reads each family in a
        single statement. Missing notes are omitted, matching the per-note
        ``NoteNotFound`` that callers treat as "skip".
        """
        if not note_ids:
            return {}
        with self._uow() as uow:
            notes = uow.notes.get_many(user_id, note_ids)
            if not notes:
                return {}
            tags = uow.tags.list_for_notes(
                user_id,
                [note.id for note in notes],
            )
            note_types = {
                note_type.id: note_type
                for note_type in uow.note_types.list_for_user(
                    user_id,
                    include_hidden=True,
                )
            }
            return {
                note.id: _index_document(
                    NoteView(
                        note=note,
                        options=(),
                        cards=(),
                        tags=tags.get(note.id, ()),
                    ),
                    note_types.get(note.note_type_id),
                )
                for note in notes
            }

    def all_note_ids(self, user_id: UserId) -> tuple[UUID, ...]:
        return tuple(self.search_note_ids(user_id, ""))

    def note_hashes(self, user_id: UserId) -> dict[UUID, str]:
        with self._uow() as uow:
            return dict(uow.notes.list_hashes(user_id))

    def retrieval_hashes(self, user_id: UserId) -> dict[UUID, str]:
        """Index hashes: canonical content plus note-type searchability metadata.

        A field rename, reorder, or ``exclude_from_search`` change updates the
        signature, so existing vectors become stale and are re-embedded with
        the new document text.

        Computing this is O(notes) (a hash per note) and every retrieval request
        asks for it, so the result is cached until the next committed write.
        """
        generation = retrieval_generation()
        if generation != self._retrieval_generation:
            self._retrieval_hashes.clear()
            self._retrieval_generation = generation
        cached = self._retrieval_hashes.get(user_id)
        if cached is not None:
            return cached
        with self._uow() as uow:
            sources = uow.notes.list_retrieval_sources(user_id)
            signatures = {
                note_type.id: _note_type_search_signature(note_type)
                for note_type in uow.note_types.list_for_user(
                    user_id,
                    include_hidden=True,
                )
            }
        hashes = {
            note_id: _retrieval_content_hash(
                content_hash,
                signatures.get(note_type_id, "no-note-type"),
            )
            for note_id, (note_type_id, content_hash) in sources.items()
        }
        self._retrieval_hashes[user_id] = hashes
        return hashes

    def _retrievability_for(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        records: Sequence[BrowserRecord],
    ) -> dict[UUID, float | None]:
        return self._retrievability_for_cards(
            uow,
            user_id,
            [record.card_id for record in records],
        )

    def _retrievability_for_cards(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> dict[UUID, float | None]:
        """Current FSRS retrievability for the given cards.

        Only the visible page is computed. The calculation stays inside the
        fsrs_core engine; this method only supplies the card, its preset, and
        the study-day elapsed count.
        """
        if self._engine is None or not card_ids:
            return {}
        ids = [CardId(card_id) for card_id in card_ids]
        cards: dict[CardId, Card] = {}
        get_many = getattr(uow.cards, "get_many", None)
        batch_loaded = False
        if callable(get_many):
            try:
                for card in get_many(user_id, ids):
                    cards[card.id] = card
                batch_loaded = True
            except FsrsValidationError:
                cards.clear()
        if not batch_loaded:
            for candidate_id in ids:
                try:
                    card = uow.cards.get(user_id, candidate_id)
                except FsrsValidationError:
                    # Legacy or test rows can be internally inconsistent; the
                    # browser still lists them and simply omits retrievability.
                    continue
                if card is not None:
                    cards[card.id] = card
        presets = {
            preset.id: preset for preset in uow.presets.list_for_user(user_id)
        }
        settings = uow.settings.get(user_id)
        if settings is None:
            return {}
        at = self._clock.now_utc()
        resolver = EffectiveConfigResolver()
        # The effective scheduler depends only on the preset and the card-level
        # retention override, so resolve each pair once instead of rebuilding
        # (and re-validating) a SchedulerConfig for every card.
        resolved: dict[
            tuple[PresetId, float | None], SchedulerConfig | None
        ] = {}
        values: dict[UUID, float | None] = {}
        for card_id in card_ids:
            card = cards.get(CardId(card_id))
            if (
                card is None
                or card.state is State.NEW
                or card.last_review is None
            ):
                values[card_id] = None
                continue
            preset = presets.get(card.preset_id)
            if preset is None:
                values[card_id] = None
                continue
            elapsed = settings.calendar.elapsed_study_days(
                card.last_review,
                at,
            )
            engine_days = (
                0
                if card.state in (State.LEARNING, State.RELEARNING)
                and at - card.last_review < timedelta(days=1)
                else elapsed
            )
            key = (card.preset_id, card.retention_override)
            if key not in resolved:
                try:
                    resolved[key] = resolver.resolve(preset, card).scheduler
                except (FsrsValidationError, InvalidRetention):
                    resolved[key] = None
            scheduler = resolved[key]
            if scheduler is None:
                values[card_id] = None
                continue
            values[card_id] = self._engine.retrievability(
                card,
                at,
                engine_days,
                scheduler,
            )
        return values

    def _rsd_inputs_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> Sequence[RsdInput]:
        """Load the narrow scheduling projection RSD needs.

        The SQL adapter exposes ``list_rsd_inputs``; implementations without it
        fall back to full card loads so alternate unit-of-work fakes still work.
        """
        ids = [CardId(card_id) for card_id in card_ids]
        loader = getattr(uow.cards, "list_rsd_inputs", None)
        if callable(loader):
            return tuple(loader(user_id, ids))
        inputs: list[RsdInput] = []
        get_many = getattr(uow.cards, "get_many", None)
        if callable(get_many):
            for card in get_many(user_id, ids):
                inputs.append(
                    RsdInput(
                        card_id=card.id,
                        preset_id=card.preset_id,
                        stability=card.stability,
                        last_review=card.last_review,
                        retention_override=card.retention_override,
                    )
                )
        return inputs

    def _resolve_rsd_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
        condition: RsdCondition,
    ) -> dict[UUID, float | None]:
        """Resolve RSD inside an existing unit of work (no nesting)."""
        ids = list(dict.fromkeys(card_ids))
        if not ids:
            return {}
        if self._engine is None:
            return {card_id: None for card_id in ids}
        settings = uow.settings.get(user_id)
        if settings is None:
            return {card_id: None for card_id in ids}
        presets: dict[UUID, SchedulingPreset] = {
            cast(UUID, preset.id): preset
            for preset in uow.presets.list_for_user(user_id)
        }
        inputs = self._rsd_inputs_in(uow, user_id, ids)
        return resolve_rsd_values(
            inputs,
            presets=presets,
            calendar=settings.calendar,
            now=self._clock.now_utc(),
            condition=condition,
            engine=cast(RsdEngine, self._engine),
            cache=self._rsd_cache,
            user_id=user_id,
        )

    def resolve_rsd(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
        condition: RsdCondition,
    ) -> dict[UUID, float | None]:
        """Public RSD resolver for consumers outside the Browser page path."""
        with self._uow() as uow:
            return self._resolve_rsd_in(uow, user_id, card_ids, condition)

    def browse_cards(
        self,
        user_id: UserId,
        *,
        query: str = "",
        sort: str = "sort_field",
        direction: str = "asc",
        limit: int = 100,
        offset: int = 0,
        note_ids: Sequence[UUID] | None = None,
        case_sensitive: bool = False,
        rsd: RsdCondition | None = None,
    ) -> BrowserPage:
        if not _is_browser_sort(sort):
            raise InvalidSearch(f"Unknown browser sort column: {sort!r}.")
        if direction not in {"asc", "desc"}:
            raise InvalidSearch("Sort direction must be ascending or descending.")
        if sort == "relevance" and note_ids is None:
            raise InvalidSearch("Relevance sort requires note_ids.")
        if sort in RSD_SORTS and rsd is None:
            raise InvalidSearch("RSD sorting requires an RSD date.")
        expression = parse_search(query)
        limit = max(1, min(limit, BROWSER_MAX_LIMIT))
        offset = max(0, offset)
        ordered_note_ids = (
            tuple(dict.fromkeys(note_ids)) if note_ids is not None else None
        )
        note_id_set = (
            frozenset(ordered_note_ids)
            if ordered_note_ids is not None
            else None
        )
        if note_id_set is not None and not note_id_set:
            return BrowserPage(total=0, offset=offset, limit=limit, items=())
        rank = (
            {note_id: index for index, note_id in enumerate(ordered_note_ids)}
            if sort == "relevance" and ordered_note_ids is not None
            else None
        )
        with self._uow() as uow:
            if self._browser_search_backend != "python":
                context = self._browser_search_context_in(
                    uow,
                    user_id,
                    case_sensitive=case_sensitive,
                )
                if rsd is not None:
                    rsd_page = self._browse_cards_with_rsd_in(
                        uow,
                        user_id,
                        context,
                        expression,
                        rsd,
                        sort=sort,
                        direction=direction,
                        limit=limit,
                        offset=offset,
                        note_id_set=note_id_set,
                        ordered_note_ids=ordered_note_ids,
                        rank=rank,
                    )
                    if rsd_page is not None:
                        return rsd_page
                else:
                    result = uow.browser.search_page(
                        user_id,
                        expression,
                        context,
                        sort=sort,
                        direction=direction,
                        limit=limit,
                        offset=offset,
                        note_ids=note_id_set,
                        relevance_order=(
                            ordered_note_ids if rank is not None else None
                        ),
                    )
                    if result is not None:
                        retrievability = self._retrievability_for(
                            uow,
                            user_id,
                            result.records,
                        )
                        day_cache: dict[datetime, date] = {}
                        items = [
                            _browser_row(
                                record,
                                context.note_types,
                                context.deck_paths,
                                context.today,
                                context.calendar,
                                retrievability.get(record.card_id),
                                day_cache,
                            )
                            for record in result.records
                        ]
                        sort_browser_rows(items, sort, direction, rank)
                        return BrowserPage(
                            total=result.total,
                            offset=offset,
                            limit=limit,
                            items=tuple(items),
                        )
            rows, now, today = self._browser_rows_in(uow, user_id)
            matching = [
                row
                for row in rows
                if (note_id_set is None or row.note_id in note_id_set)
                and expression.matches(
                    row,
                    now=now,
                    today=today,
                    case_sensitive=case_sensitive,
                )
            ]
            if rsd is not None:
                rsd_values = self._resolve_rsd_in(
                    uow,
                    user_id,
                    [row.card_id for row in matching],
                    rsd,
                )
                matching = [
                    replace(row, rsd=rsd_values.get(row.card_id))
                    for row in matching
                    if rsd.matches(rsd_values.get(row.card_id))
                ]
            sort_browser_rows(matching, sort, direction, rank)
            page = matching[offset : offset + limit]
            values = self._retrievability_for_cards(
                uow,
                user_id,
                [row.card_id for row in page],
            )
            if values:
                page = [
                    replace(row, retrievability=values[row.card_id])
                    if values.get(row.card_id) is not None
                    else row
                    for row in page
                ]
        return BrowserPage(
            total=len(matching),
            offset=offset,
            limit=limit,
            items=tuple(page),
        )

    def _browse_cards_with_rsd_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        context: BrowserSearchContext,
        expression: Any,
        rsd: RsdCondition,
        *,
        sort: str,
        direction: str,
        limit: int,
        offset: int,
        note_id_set: frozenset[UUID] | None,
        ordered_note_ids: Sequence[UUID] | None,
        rank: Mapping[UUID, int] | None,
    ) -> BrowserPage | None:
        """RSD-filtered page on the SQL search path.

        Returns ``None`` when the query cannot be compiled to SQL so the caller
        falls back to the Python oracle. The full candidate set is resolved
        first because RSD filtering changes ``total`` and pagination.
        """
        rsd_sort = sort in RSD_SORTS
        candidates = uow.browser.ordered_card_ids_for_search(
            user_id,
            expression,
            context,
            sort="sort_field" if rsd_sort else sort,
            direction="asc" if rsd_sort else direction,
            note_ids=note_id_set,
            relevance_order=(
                ordered_note_ids if rank is not None else None
            ),
        )
        if candidates is None:
            return None
        values = self._resolve_rsd_in(uow, user_id, candidates, rsd)
        passing = [
            card_id for card_id in candidates if rsd.matches(values.get(card_id))
        ]
        if rsd_sort:
            descending = sort == "descending_rsd"
            order_index = {
                card_id: index for index, card_id in enumerate(candidates)
            }

            def sort_key(card_id: UUID) -> tuple[int, float, int]:
                value = values.get(card_id)
                if value is None:
                    return (1, 0.0, order_index[card_id])
                return (
                    0,
                    -value if descending else value,
                    order_index[card_id],
                )

            passing.sort(key=sort_key)
        total = len(passing)
        page_ids = passing[offset : offset + limit]
        records = uow.browser.records_for_ids(user_id, page_ids)
        retrievability = self._retrievability_for(uow, user_id, records)
        day_cache: dict[datetime, date] = {}
        items = [
            _browser_row(
                record,
                context.note_types,
                context.deck_paths,
                context.today,
                context.calendar,
                retrievability.get(record.card_id),
                day_cache,
                rsd=values.get(record.card_id),
            )
            for record in records
        ]
        return BrowserPage(
            total=total,
            offset=offset,
            limit=limit,
            items=tuple(items),
        )

    def _browser_rows(
        self,
        user_id: UserId,
        *,
        include_retrievability: bool = False,
    ) -> tuple[tuple[BrowserRow, ...], datetime, date]:
        with self._uow() as uow:
            return self._browser_rows_in(
                uow,
                user_id,
                include_retrievability=include_retrievability,
            )

    def _browser_day_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
    ) -> tuple[datetime, date, StudyCalendar | None]:
        now = self._clock.now_utc()
        settings = uow.settings.get(user_id)
        calendar = settings.calendar if settings is not None else None
        today = calendar.study_day(now).value if calendar is not None else now.date()
        return now, today, calendar

    def _browser_search_context_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        *,
        case_sensitive: bool = False,
    ) -> BrowserSearchContext:
        now, today, calendar = self._browser_day_in(uow, user_id)
        note_types = {
            note_type.id: note_type
            for note_type in uow.note_types.list_for_user(
                user_id,
                include_hidden=True,
            )
        }
        return BrowserSearchContext(
            user_id=user_id,
            now=now,
            today=today,
            calendar=calendar,
            note_types=note_types,
            deck_paths=deck_paths(uow.decks.list_for_user(user_id)),
            case_sensitive=case_sensitive,
        )

    def _browser_rows_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        *,
        include_retrievability: bool = False,
    ) -> tuple[tuple[BrowserRow, ...], datetime, date]:
        """Build browser rows inside an existing unit of work.

        Scope resolution already holds a read unit of work, so opening another
        one here would nest transactions on some backends. Retrievability is
        opt-in because most callers only use the row's content and scheduling
        fields; computing it costs one engine call per card.
        """
        now, today, calendar = self._browser_day_in(uow, user_id)
        note_types = {
            note_type.id: note_type
            for note_type in uow.note_types.list_for_user(
                user_id,
                include_hidden=True,
            )
        }
        deck_path_map = deck_paths(uow.decks.list_for_user(user_id))
        records = uow.browser.list_for_user(user_id)
        retrievability = (
            self._retrievability_for(uow, user_id, records)
            if include_retrievability
            else {}
        )
        day_cache: dict[datetime, date] = {}
        rows = [
            _browser_row(
                record,
                note_types,
                deck_path_map,
                today,
                calendar,
                retrievability.get(record.card_id),
                day_cache,
            )
            for record in records
        ]
        return tuple(rows), now, today

    def browse_counts(
        self,
        user_id: UserId,
        *,
        query: str = "",
        case_sensitive: bool = False,
        rsd: RsdCondition | None = None,
    ) -> BrowserCounts:
        """Count cards the way each sidebar filter would select them.

        Deck totals roll up their descendants, like the ``deck:`` query. The
        due buckets partition active study cards by study day, so all_due equals
        due_today plus overdue; added/edited/rated mirror their query windows.

        Counts are scope-aware: when a query or an RSD condition is present they
        aggregate only the cards that scope selects, so the sidebar agrees with
        the table. With neither, the library-wide totals are unchanged and no
        candidate collection or engine work runs.
        """
        expression = parse_search(query) if query.strip() else None
        with self._uow() as uow:
            now, today, calendar = self._browser_day_in(uow, user_id)
            note_types = {
                note_type.id: note_type
                for note_type in uow.note_types.list_for_user(
                    user_id,
                    include_hidden=True,
                )
            }
            deck_path_map = deck_paths(uow.decks.list_for_user(user_id))
            card_ids: Sequence[UUID] | None = None
            if expression is not None or rsd is not None:
                card_ids = self._counts_card_ids_in(
                    uow,
                    user_id,
                    expression,
                    case_sensitive=case_sensitive,
                    rsd=rsd,
                )
            aggregates = uow.browser.aggregate_counts(
                user_id,
                today=today,
                today_start=_study_day_start(calendar, now, 0),
                tomorrow_start=_study_day_start(calendar, now, 1),
                yesterday_start=_study_day_start(calendar, now, -1),
                card_ids=card_ids,
            )
        return _browser_counts_from_aggregates(aggregates, deck_path_map, note_types)

    def _counts_card_ids_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        expression: Any,
        *,
        case_sensitive: bool,
        rsd: RsdCondition | None,
    ) -> Sequence[UUID]:
        """The cards a scoped counts request aggregates.

        ``expression`` is ``None`` when no query is active, in which case the
        scope is every actionable card (plus the RSD filter). The SQL path is
        preferred; an uncompilable query falls back to the Python oracle.
        """
        if expression is not None and self._browser_search_backend != "python":
            context = self._browser_search_context_in(
                uow,
                user_id,
                case_sensitive=case_sensitive,
            )
            candidates = uow.browser.card_ids_for_search(
                user_id,
                expression,
                context,
            )
            if candidates is not None:
                return self._apply_rsd_filter_in(uow, user_id, candidates, rsd)
        if expression is None and self._browser_search_backend != "python":
            context = self._browser_search_context_in(
                uow,
                user_id,
                case_sensitive=case_sensitive,
            )
            candidates = uow.browser.card_ids_for_search(
                user_id,
                parse_search(""),
                context,
            )
            if candidates is not None:
                return self._apply_rsd_filter_in(uow, user_id, candidates, rsd)
        rows, now, today = self._browser_rows_in(uow, user_id)
        matching = [
            row
            for row in rows
            if expression is None
            or expression.matches(
                row,
                now=now,
                today=today,
                case_sensitive=case_sensitive,
            )
        ]
        return self._apply_rsd_filter_in(
            uow,
            user_id,
            [row.card_id for row in matching],
            rsd,
        )

    def _apply_rsd_filter_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
        rsd: RsdCondition | None,
    ) -> Sequence[UUID]:
        if rsd is None:
            return card_ids
        values = self._resolve_rsd_in(uow, user_id, card_ids, rsd)
        return [card_id for card_id in card_ids if rsd.matches(values.get(card_id))]

    def rebuild_search_index(self, user_id: UserId) -> None:
        """Recompute every derived browser-search value for one user."""
        with self._uow() as uow:
            uow.notes.rebuild_search_index(user_id)
            uow.decks.rebuild_paths(user_id)
            uow.tags.rebuild_name_folds(user_id)
            uow.note_types.rebuild_template_name_folds(user_id)
            uow.commit()

    def statistics_cards(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        search: str = "",
    ) -> tuple[StatisticsCard, ...]:
        """Return active cards within a deck subtree and browser search.

        Statistics only needs a narrow card projection: their note text, tags,
        and browser metadata are never read. The SQL search path supplies the
        matching card ids; the Python matcher (kept for the fallback) is held
        equivalent by ``test_search_equivalence``.
        """
        query = search.strip()
        generation = library_generation()
        with self._uow() as uow:
            _now, today, calendar = self._browser_day_in(uow, user_id)
            cached = self._statistics_cards.get(user_id)
            if (
                cached is not None
                and cached[0] == generation
                and cached[1] == today
            ):
                cards = cached[2]
            else:
                cards = self._build_statistics_cards(
                    user_id,
                    uow=uow,
                    today=today,
                    calendar=calendar,
                )
                self._statistics_cards[user_id] = (generation, today, cards)
            if deck_id is None:
                deck_selector: set[UUID] | None = None
            else:
                deck_selector = self._descendant_deck_ids(
                    uow.decks.list_for_user(user_id),
                    [deck_id],
                    include_subdecks=True,
                )
            allowed: set[UUID] | None = None
            if query:
                expression = parse_search(query)
                context = self._browser_search_context_in(uow, user_id)
                matched = uow.browser.card_ids_for_search(
                    user_id,
                    expression,
                    context,
                )
                if matched is None:
                    rows, now, today = self._browser_rows_in(uow, user_id)
                    return tuple(
                        StatisticsCard(
                            card_id=row.card_id,
                            note_id=row.note_id,
                            deck_id=row.deck_id,
                            state=row.state,
                            due=row.due,
                            due_day=row.due_day,
                            stability=row.stability,
                            difficulty=row.difficulty,
                            last_review=row.last_review,
                            created_day=row.created_day,
                            suspended=row.suspended,
                            buried=row.buried,
                        )
                        for row in rows
                        if (
                            deck_selector is None
                            or row.deck_id in deck_selector
                        )
                        and expression.matches(row, now=now, today=today)
                    )
                allowed = set(matched)
        return tuple(
            card
            for card in cards
            if (deck_selector is None or card.deck_id in deck_selector)
            and (allowed is None or card.card_id in allowed)
        )

    def _build_statistics_cards(
        self,
        user_id: UserId,
        *,
        uow: ContentUnitOfWork,
        today: date,
        calendar: StudyCalendar | None,
    ) -> tuple[StatisticsCard, ...]:
        sources = uow.browser.list_statistics_for_user(user_id)
        day_cache: dict[datetime, date] = {}

        def day_of(value: datetime) -> date:
            if calendar is None:
                return value.date()
            cached = day_cache.get(value)
            if cached is None:
                cached = calendar.study_day(value).value
                day_cache[value] = cached
            return cached

        cards: list[StatisticsCard] = []
        for source in sources:
            cards.append(
                StatisticsCard(
                    source.card_id,
                    source.note_id,
                    source.deck_id,
                    source.state,
                    source.due,
                    day_of(source.due),
                    source.stability,
                    source.difficulty,
                    source.last_review,
                    day_of(source.created_at),
                    source.suspended,
                    source.burial_until is not None
                    and source.burial_until > today.isoformat(),
                )
            )
        return tuple(cards)

    def search_note_ids(
        self,
        user_id: UserId,
        query: str,
        *,
        rsd: RsdCondition | None = None,
    ) -> set[UUID]:
        """Resolve a browser search to the active notes that own matching cards.

        This is the unbounded counterpart to ``browse_cards`` for scoped
        exports; it reuses the same search grammar and denormalized rows. A
        non-null ``rsd`` narrows the matching cards first, then maps the
        passing cards to their notes.
        """
        expression = parse_search(query)
        with self._uow() as uow:
            context = self._browser_search_context_in(uow, user_id)
            if rsd is not None:
                card_ids = uow.browser.card_ids_for_search(
                    user_id, expression, context
                )
                if card_ids is not None:
                    return self._note_ids_for_rsd_cards_in(
                        uow, user_id, card_ids, rsd
                    )
                rows, now, today = self._browser_rows_in(uow, user_id)
                matching = [
                    row
                    for row in rows
                    if expression.matches(row, now=now, today=today)
                ]
                values = self._resolve_rsd_in(
                    uow,
                    user_id,
                    [row.card_id for row in matching],
                    rsd,
                )
                return {
                    row.note_id
                    for row in matching
                    if rsd.matches(values.get(row.card_id))
                }
            note_ids = uow.browser.note_ids_for_search(
                user_id, expression, context
            )
        if note_ids is not None:
            return set(note_ids)
        rows, now, today = self._browser_rows(user_id)
        return {
            row.note_id
            for row in rows
            if expression.matches(row, now=now, today=today)
        }

    def _note_ids_for_rsd_cards_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
        rsd: RsdCondition,
    ) -> set[UUID]:
        values = self._resolve_rsd_in(uow, user_id, card_ids, rsd)
        passing = [
            CardId(card_id)
            for card_id in card_ids
            if rsd.matches(values.get(card_id))
        ]
        if not passing:
            return set()
        definitions = uow.card_definitions.list_active_for_card_ids(
            user_id, passing
        )
        return {definition.note_id for definition in definitions}

    def search_card_ids(self, user_id: UserId, query: str) -> tuple[CardId, ...]:
        """Resolve a browser search to every matching active card id.

        Session scopes use this so a query reaches the same card universe as
        the Browser and the filtered summary, including descendant tags.
        """
        expression = parse_search(query)
        with self._uow() as uow:
            context = self._browser_search_context_in(uow, user_id)
            card_ids = uow.browser.card_ids_for_search(
                user_id, expression, context
            )
        if card_ids is not None:
            return tuple(CardId(card_id) for card_id in card_ids)
        rows, now, today = self._browser_rows(user_id)
        return tuple(
            CardId(row.card_id)
            for row in rows
            if expression.matches(row, now=now, today=today)
        )

    def delete_note(self, user_id: UserId, note_id: UUID) -> None:
        with self._uow() as uow:
            self.delete_note_in_uow(uow, user_id, note_id)
            uow.commit()

    def _soft_delete_definition(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        definition: CardDefinition,
        *,
        now: datetime,
        batch_id: UUID,
    ) -> None:
        """Soft-delete one card binding, and its note when it was the last card."""
        uow.card_definitions.save(
            user_id,
            replace(
                definition,
                deleted_at=now,
                deleted_reason=USER,
                deletion_batch_id=batch_id,
                updated_at=now,
            ),
        )
        siblings = [
            other
            for other in uow.card_definitions.list_active_for_note(
                user_id,
                definition.note_id,
            )
            if other.id != definition.id
        ]
        if not siblings:
            note = uow.notes.get(user_id, definition.note_id)
            if note is not None and note.deleted_at is None:
                uow.notes.save(
                    user_id,
                    replace(
                        note,
                        deleted_at=now,
                        deleted_reason=USER,
                        deletion_batch_id=batch_id,
                        updated_at=now,
                    ),
                )

    def delete_card(self, user_id: UserId, card_id: UUID) -> None:
        """Soft-delete one card, and the note when it was the last card.

        A note with other remaining cards keeps them; review history stays
        append-only in both cases. The card and the note it takes with it share
        one recycle-bin batch so restore can bring back the pair.
        """
        now = self._clock.now_utc()
        with self._uow() as uow:
            definition = uow.card_definitions.find_active_by_fsrs_card(
                user_id,
                CardId(card_id),
            )
            if definition is None:
                raise CardDefinitionNotFound(card_id)
            self._soft_delete_definition(
                uow,
                user_id,
                definition,
                now=now,
                batch_id=new_deletion_batch(),
            )
            uow.commit()

    def delete_card_definition(self, user_id: UserId, card_definition_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            definition = uow.card_definitions.get(user_id, card_definition_id)
            if definition is None or definition.deleted_at is not None:
                raise CardDefinitionNotFound(card_definition_id)
            self._soft_delete_definition(
                uow,
                user_id,
                definition,
                now=now,
                batch_id=new_deletion_batch(),
            )
            uow.commit()

    # -- tags --------------------------------------------------------------

    def note_ids_for_query(self, user_id: UserId, query: str) -> tuple[UUID, ...]:
        """Resolve a browser search to a deterministic note-id order."""
        return tuple(sorted(self.search_note_ids(user_id, query), key=str))

    def apply_tag_changes_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        *,
        mode: str,
        tags: Sequence[str],
        note_ids: Sequence[UUID],
        now: datetime | None = None,
    ) -> tuple[
        int,
        dict[UUID, tuple[str, ...]],
        dict[UUID, tuple[str, ...]],
    ]:
        """Apply one tag rule to a set of notes and return before/after tags.

        Tag edits are content edits: they recompute the note's canonical hash
        and advance its revision, exactly like an editor save. The reserved
        ``marked`` tag is always preserved. The caller owns the transaction.
        """
        if mode not in ("add", "remove", "replace"):
            raise InvalidNote("tag mode must be add, remove, or replace")
        requested = set(normalize_note_tags(tags))
        if len(requested) > 50:
            raise InvalidNote("a tag proposal may carry at most 50 tags")
        stamp = now or self._clock.now_utc()
        before: dict[UUID, tuple[str, ...]] = {}
        after: dict[UUID, tuple[str, ...]] = {}
        changed = 0
        for note_id in note_ids:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            current = set(uow.tags.list_for_note(user_id, note_id))
            if mode == "add":
                updated = current | requested
            elif mode == "remove":
                updated = current - requested
            else:
                updated = set(requested)
            if "marked" in current:
                updated.add("marked")
            if updated == current:
                continue
            names = normalize_note_tags(updated)
            pairs = uow.tags.ensure(user_id, names, now=stamp)
            uow.tags.set_for_note(
                user_id,
                note_id,
                [tag_id for _name, tag_id in pairs],
            )
            new_hash = note_content_hash(note.note_type_key, note.fields, names)
            if new_hash != note.content_hash:
                uow.notes.save(
                    user_id,
                    replace(
                        note,
                        content_hash=new_hash,
                        revision=note.revision + 1,
                        updated_at=stamp,
                    ),
                )
            before[note_id] = tuple(sorted(current))
            after[note_id] = tuple(sorted(names))
            changed += 1
        return changed, before, after

    def restore_tags_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        *,
        before: Mapping[UUID, Sequence[str]],
        expected_after: Mapping[UUID, Sequence[str]],
        now: datetime | None = None,
    ) -> int:
        """Restore tags recorded by ``apply_tag_changes_in_uow``.

        If a note's current tags no longer match the applied result, the undo
        is refused rather than clobbering a later manual edit.
        """
        stamp = now or self._clock.now_utc()
        restored = 0
        for note_id, previous in before.items():
            note = uow.notes.get(user_id, note_id)
            if note is None:
                continue
            current = set(uow.tags.list_for_note(user_id, note_id))
            if current != set(expected_after.get(note_id, ())):
                raise TagChangeConflict(note_id)
            pairs = uow.tags.ensure(
                user_id,
                normalize_note_tags(previous),
                now=stamp,
            )
            names = tuple(name for name, _tag_id in pairs)
            uow.tags.set_for_note(
                user_id,
                note_id,
                [tag_id for _name, tag_id in pairs],
            )
            new_hash = note_content_hash(note.note_type_key, note.fields, names)
            if new_hash != note.content_hash:
                uow.notes.save(
                    user_id,
                    replace(
                        note,
                        content_hash=new_hash,
                        revision=note.revision + 1,
                        updated_at=stamp,
                    ),
                )
            restored += 1
        return restored

    def list_tags(self, user_id: UserId) -> Sequence[TagSummary]:
        with self._uow() as uow:
            return tuple(uow.tags.list_for_user(user_id))

    # -- importance --------------------------------------------------------

    def _importance_label_map(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
    ) -> dict[int, ImportanceLabel]:
        labels = {label.tier: label for label in uow.importances.labels(user_id)}
        for default in DEFAULT_IMPORTANCE_LABELS:
            labels.setdefault(default.tier, default)
        return labels

    def _resolve_card_importance_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_id: UUID,
    ) -> ImportanceResolution:
        card = uow.cards.get(user_id, CardId(card_id))
        if card is None:
            raise CardNotFound(card_id)
        definition = uow.card_definitions.find_active_by_fsrs_card(
            user_id,
            CardId(card_id),
        )
        if definition is None:
            raise CardDefinitionNotFound(card_id)
        note = uow.notes.get(user_id, definition.note_id)
        if note is None:
            raise NoteNotFound(definition.note_id)
        return resolve_importance(
            uow.importances.get_card(user_id, CardId(card_id)),
            note.importance,
            labels=self._importance_label_map(uow, user_id),
        )

    def _resolve_note_importance_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
    ) -> ImportanceResolution:
        return resolve_importance(
            None,
            note.importance,
            labels=self._importance_label_map(uow, user_id),
        )

    def resolve_card_importance(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> ImportanceResolution:
        with self._uow() as uow:
            return self._resolve_card_importance_in_uow(uow, user_id, card_id)

    def get_card_importance(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> ImportanceResolution:
        return self.resolve_card_importance(user_id, card_id)

    def set_card_importance(
        self,
        user_id: UserId,
        card_id: UUID,
        tier: int | None,
    ) -> ImportanceResolution:
        value = _validate_importance_tier(tier)
        now = self._clock.now_utc()
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            definition = uow.card_definitions.find_active_by_fsrs_card(
                user_id,
                CardId(card_id),
            )
            if definition is None:
                raise CardDefinitionNotFound(card_id)
            if value is None:
                uow.importances.clear_card(user_id, CardId(card_id))
            else:
                uow.importances.set_card(
                    user_id,
                    CardId(card_id),
                    value,
                    now=now,
                )
            resolution = self._resolve_card_importance_in_uow(
                uow,
                user_id,
                card_id,
            )
            uow.commit()
            return resolution

    def resolve_note_importance(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> ImportanceResolution:
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            return self._resolve_note_importance_in_uow(uow, user_id, note)

    def get_note_importance(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> ImportanceResolution:
        return self.resolve_note_importance(user_id, note_id)

    def set_note_importance(
        self,
        user_id: UserId,
        note_id: UUID,
        tier: int | None,
    ) -> ImportanceResolution:
        value = _validate_importance_tier(tier)
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            if value is None:
                uow.importances.clear_note(user_id, note_id)
                note = replace(note, importance=None)
            else:
                uow.importances.set_note(user_id, note_id, value)
                note = replace(note, importance=value)
            resolution = self._resolve_note_importance_in_uow(
                uow,
                user_id,
                note,
            )
            uow.commit()
            return resolution

    def set_notes_importance(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        tier: int | None,
    ) -> int:
        """Set or clear the note tier for many notes; return the changed count.

        Deduped IDs are validated once, every note must exist, and all writes
        share one unit of work so the browser refresh coalesces.
        """
        value = _validate_importance_tier(tier)
        wanted = tuple(dict.fromkeys(note_ids))
        changed = 0
        with self._uow() as uow:
            notes = self._require_notes(uow, user_id, wanted)
            for note in notes:
                if note.importance == value:
                    continue
                if value is None:
                    uow.importances.clear_note(user_id, note.id)
                else:
                    uow.importances.set_note(user_id, note.id, value)
                changed += 1
            uow.commit()
        return changed

    def set_cards_importance(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
        tier: int | None,
    ) -> int:
        """Set or clear the card override for many cards; return the changed count.

        Deduped IDs are validated once, every card must be an active
        definition owned by the user, and all writes share one unit of work so
        the browser refresh coalesces.
        """
        value = _validate_importance_tier(tier)
        wanted = tuple(dict.fromkeys(card_ids))
        now = self._clock.now_utc()
        changed = 0
        with self._uow() as uow:
            self._require_cards(uow, user_id, wanted)
            current = uow.importances.get_many(
                user_id,
                [CardId(card_id) for card_id in wanted],
            )
            for card_id in wanted:
                if current.get(CardId(card_id)) == value:
                    continue
                if value is None:
                    uow.importances.clear_card(user_id, CardId(card_id))
                else:
                    uow.importances.set_card(
                        user_id,
                        CardId(card_id),
                        value,
                        now=now,
                    )
                changed += 1
            uow.commit()
        return changed

    def get_importance_labels(self, user_id: UserId) -> Sequence[ImportanceLabel]:
        with self._uow() as uow:
            labels = tuple(uow.importances.labels(user_id))
            return labels or DEFAULT_IMPORTANCE_LABELS

    def save_importance_labels(
        self,
        user_id: UserId,
        labels: Sequence[ImportanceLabel],
    ) -> Sequence[ImportanceLabel]:
        by_tier = {label.tier: label for label in labels}
        if set(by_tier) != {1, 2, 3} or len(labels) != 3:
            raise InvalidImportanceLabels()
        try:
            for label in labels:
                validate_tenths(label.value_tenths)
        except ValueError as error:
            raise InvalidImportanceLabels(str(error)) from error
        if not (
            by_tier[1].value_tenths
            > by_tier[2].value_tenths
            > by_tier[3].value_tenths
        ):
            raise InvalidImportanceLabels(
                "Importance values must satisfy a > b > c"
            )
        now = self._clock.now_utc()
        with self._uow() as uow:
            uow.importances.save_labels(user_id, labels, now=now)
            uow.commit()
        return tuple(sorted(labels, key=lambda label: label.tier))

    # -- retention ---------------------------------------------------------

    def resolve_card_retention(self, user_id: UserId, card_id: UUID) -> CardRetention:
        with self._uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                raise CardNotFound(card_id)
            definition = uow.card_definitions.find_active_by_fsrs_card(
                user_id,
                CardId(card_id),
            )
            if definition is None:
                raise CardDefinitionNotFound(card_id)
            note = uow.notes.get(user_id, definition.note_id)
            if note is None:
                raise NoteNotFound(definition.note_id)
            preset = uow.presets.get(user_id, card.preset_id)
            if preset is None:
                raise PresetNotFound(card.preset_id)
            deck_override: float | None = None
            for deck in uow.decks.list_ancestors(user_id, note.deck_id):
                if deck.retention_override is not None:
                    deck_override = deck.retention_override
                    break
            config = EffectiveConfigResolver().resolve(preset, card, deck_override)
            return CardRetention(
                card_id=CardId(card_id),
                retention=config.desired_retention,
                source=config.retention_source.value,
            )

    def set_card_retention(
        self,
        user_id: UserId,
        card_id: UUID,
        retention: float | None,
    ) -> CardRetention:
        """Set or clear the card's desired-retention override.

        ``None`` clears the override and restores the deck/preset value. The
        supported band is 0.80–0.95; higher targets add workload without a
        meaningful recall gain.
        """

        if retention is not None and not MIN_RETENTION <= retention <= MAX_RETENTION:
            raise InvalidCardAction(
                "A card retention override must be between 80% and 97%."
            )
        now = self._clock.now_utc()
        with self._uow() as uow:
            card = self._require_card(uow, user_id, card_id)
            updated = replace(
                card,
                retention_override=retention,
                updated_at=now,
            )
            uow.cards.save(user_id, updated, expected_version=card.version)
            uow.commit()
        return self.resolve_card_retention(user_id, card_id)

    def card_branch_importance(
        self,
        user_id: UserId,
        root_deck_id: UUID,
        card_ids: Sequence[UUID],
    ) -> dict[UUID, int]:
        """Return the first-level branch importance under ``root_deck_id``.

        Values are in tenths (1-99). Cards directly in the root, or outside its
        subtree, get the neutral 50. The selected deck's own value is
        deliberately not used.
        """

        with self._uow() as uow:
            deck_map = uow.card_definitions.card_deck_map(
                user_id,
                [CardId(card_id) for card_id in card_ids],
            )
            decks = {deck.id: deck for deck in uow.decks.list_for_user(user_id)}
            result: dict[UUID, int] = {}
            for card_id, deck_id in deck_map.items():
                current: UUID | None = deck_id
                weight = 50
                seen: set[UUID] = set()
                while current is not None and current not in seen:
                    seen.add(current)
                    deck = decks.get(current)
                    if deck is None:
                        break
                    if deck.parent_id == root_deck_id:
                        weight = deck.branch_importance_tenths
                        break
                    if deck.id == root_deck_id:
                        weight = 50
                        break
                    current = deck.parent_id
                result[card_id] = weight
            return result

    def deck_retention_override(self, user_id: UserId, card_id: UUID) -> float | None:
        context = self.card_contexts(user_id, (CardId(card_id),)).get(CardId(card_id))
        return context.deck_retention_override if context is not None else None

    def deck_daily_limits(
        self,
        user_id: UserId,
        deck_ids: Sequence[UUID],
        study_day: StudyDay,
    ) -> Mapping[UUID, DeckDailyLimits]:
        with self._uow() as uow:
            return self.deck_daily_limits_in(uow, user_id, deck_ids, study_day)

    def deck_daily_limits_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        deck_ids: Sequence[UUID],
        study_day: StudyDay,
    ) -> Mapping[UUID, DeckDailyLimits]:
        """Resolve effective limits for the requested decks, without ancestors."""
        wanted = tuple(dict.fromkeys(deck_ids))
        if not wanted:
            return {}
        decks = [
            deck
            for deck in uow.decks.list_for_user(user_id)
            if deck.id in wanted
        ]
        presets = {
            UUID(str(preset.id)): preset
            for preset in uow.presets.list_for_user(user_id)
        }
        today = uow.decks.today_limits(user_id, wanted, study_day)
        return resolve_deck_limits(decks, presets, today, study_day)

    def card_deck_map(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> Mapping[CardId, UUID]:
        with self._uow() as uow:
            return uow.card_definitions.card_deck_map(user_id, card_ids)

    def card_deck_options(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        at: datetime,
        pool_policy: LimitPoolPolicy | None = None,
        derive_adhoc_pool_policy: bool = False,
    ) -> tuple[float | None, DailyLimitClaim | None]:
        """The deck retention override and daily-limit claim for one card."""
        with self._uow() as uow:
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            study_day = settings.calendar.study_day(at)
            context = self.card_contexts_in(
                uow,
                user_id,
                (CardId(card_id),),
            ).get(CardId(card_id))
            if context is None:
                return None, None
            limits = self.deck_daily_limits_in(
                uow,
                user_id,
                (context.deck_id,),
                study_day,
            ).get(context.deck_id)
            if limits is None:
                return context.deck_retention_override, None
            pools = self._claim_pools_in(
                uow,
                user_id,
                study_day,
                pool_policy,
                context.deck_id,
                derive_adhoc=derive_adhoc_pool_policy,
            )
            return context.deck_retention_override, DailyLimitClaim(
                deck_id=context.deck_id,
                study_day=study_day,
                new_per_day=limits.new_per_day,
                reviews_per_day=limits.reviews_per_day,
                pools=pools,
            )

    def limit_pool_policy(
        self,
        user_id: UserId,
        *,
        selected_deck_id: UUID,
        include_subdecks: bool,
    ) -> LimitPoolPolicy | None:
        """The pool policy for a single-deck study scope, or None."""
        with self._uow() as uow:
            deck = uow.decks.get(user_id, selected_deck_id)
            if deck is None:
                return None
            options = uow.preset_options.get(user_id, deck.preset_id)
            return LimitPoolPolicy(
                selected_deck_id=selected_deck_id,
                include_subdecks=include_subdecks,
                from_top=bool(
                    options is not None and options.limits_start_from_top
                ),
            )

    def _claim_pools_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        study_day: StudyDay,
        policy: LimitPoolPolicy | None,
        card_deck_id: UUID,
        *,
        derive_adhoc: bool,
    ) -> tuple[DailyLimitPool, ...]:
        """Resolve the subtree total caps a claim must also respect."""
        if policy is None and not derive_adhoc:
            return ()
        decks = list(uow.decks.list_for_user(user_id))
        if policy is None:
            deck = next(
                (item for item in decks if item.id == card_deck_id),
                None,
            )
            if deck is None:
                return ()
            options = uow.preset_options.get(user_id, deck.preset_id)
            if options is None or not options.limits_start_from_top:
                return ()
            policy = LimitPoolPolicy(
                selected_deck_id=card_deck_id,
                include_subdecks=True,
                from_top=True,
            )
        presets = {
            UUID(str(preset.id)): preset
            for preset in uow.presets.list_for_user(user_id)
        }
        today = uow.decks.today_limits(
            user_id,
            tuple(deck.id for deck in decks),
            study_day,
        )
        limits = resolve_deck_limits(decks, presets, today, study_day)
        return resolve_limit_pools(decks, limits, policy)

    def get_deck_today_limits(
        self,
        user_id: UserId,
        deck_id: UUID,
        *,
        at: datetime | None = None,
    ) -> DeckDailyLimits:
        with self._uow() as uow:
            self._require_deck(uow, user_id, deck_id)
            now, calendar = self._study_clock(uow, user_id)
            study_day = calendar.study_day(at or now)
            limits = self.deck_daily_limits_in(
                uow,
                user_id,
                (deck_id,),
                study_day,
            ).get(deck_id)
            if limits is None:
                raise DeckNotFound(deck_id)
            return limits

    def set_deck_today_limits(
        self,
        user_id: UserId,
        deck_id: UUID,
        *,
        new_per_day: int | None,
        reviews_per_day: int | None,
        at: datetime | None = None,
    ) -> DeckDailyLimits:
        if (new_per_day is not None and new_per_day < 0) or (
            reviews_per_day is not None and reviews_per_day < 0
        ):
            raise InvalidDeck("daily limits must be non-negative")
        with self._uow() as uow:
            self._require_deck(uow, user_id, deck_id)
            now, calendar = self._study_clock(uow, user_id)
            study_day = calendar.study_day(at or now)
            uow.decks.set_today_limits(
                user_id,
                DeckTodayLimits(
                    deck_id=deck_id,
                    study_day=study_day,
                    new_per_day=new_per_day,
                    reviews_per_day=reviews_per_day,
                    updated_at=now,
                ),
            )
            limits = self.deck_daily_limits_in(
                uow,
                user_id,
                (deck_id,),
                study_day,
            ).get(deck_id)
            uow.commit()
            if limits is None:
                raise DeckNotFound(deck_id)
            return limits

    def clear_deck_today_limits(
        self,
        user_id: UserId,
        deck_id: UUID,
        *,
        at: datetime | None = None,
    ) -> None:
        with self._uow() as uow:
            self._require_deck(uow, user_id, deck_id)
            now, calendar = self._study_clock(uow, user_id)
            study_day = calendar.study_day(at or now)
            uow.decks.delete_today_limits(user_id, deck_id, study_day)
            uow.commit()

    # -- scope and presentation -------------------------------------------

    def _filter_from_json(self, data: Mapping[str, Any]) -> CardFilter:
        try:
            deck_ids = tuple(UUID(str(value)) for value in data.get("deck_ids", ()))
            card_ids = tuple(
                CardId(UUID(str(value))) for value in data.get("card_ids", ())
            )
        except (TypeError, ValueError) as exc:
            raise InvalidGroup("group filter contains invalid identifiers") from exc
        tag = data.get("tag")
        return CardFilter(
            deck_ids=deck_ids,
            include_subdecks=bool(data.get("include_subdecks", True)),
            tag=str(tag) if tag else None,
            card_ids=card_ids,
        )

    @staticmethod
    def _descendant_deck_ids(
        decks: Sequence[Deck],
        selected: Sequence[UUID],
        *,
        include_subdecks: bool,
    ) -> set[UUID]:
        return descendant_deck_ids(
            decks,
            selected,
            include_subdecks=include_subdecks,
        )

    def _scope_card_ids(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_filter: CardFilter,
    ) -> tuple[CardId, ...]:
        deck_selector: set[UUID] | None = None
        if card_filter.deck_ids:
            decks = uow.decks.list_for_user(user_id)
            deck_selector = self._descendant_deck_ids(
                decks,
                card_filter.deck_ids,
                include_subdecks=card_filter.include_subdecks,
            )
        tag = (
            card_filter.tag.strip().lower()
            if card_filter.tag and card_filter.tag.strip()
            else None
        )
        explicit = card_filter.card_ids or None
        snapshot_members: set[CardId] | None = None
        dynamic_allowed: set[CardId] | None = None
        if card_filter.group_id is not None:
            group = self._require_group(uow, user_id, card_filter.group_id)
            if group.kind == "snapshot":
                snapshot_members = set(group.member_card_ids)
            else:
                dynamic_allowed = set(
                    self._scope_card_ids(
                        uow,
                        user_id,
                        self._filter_from_json(group.filter_json),
                    )
                )
        ids = set(
            uow.card_definitions.list_scope_card_ids(
                user_id,
                deck_ids=deck_selector,
                tag=tag,
                card_ids=explicit,
                snapshot_members=snapshot_members,
            )
        )
        if dynamic_allowed is not None:
            ids &= dynamic_allowed
        query = (
            card_filter.query.strip()
            if card_filter.query and card_filter.query.strip()
            else None
        )
        if query is not None:
            expression = parse_search(query)
            context = self._browser_search_context_in(uow, user_id)
            matched_ids = uow.browser.card_ids_for_search(
                user_id, expression, context
            )
            if matched_ids is not None:
                ids &= {CardId(card_id) for card_id in matched_ids}
            else:
                rows, now, today = self._browser_rows_in(uow, user_id)
                ids &= {
                    CardId(row.card_id)
                    for row in rows
                    if expression.matches(row, now=now, today=today)
                }
        if card_filter.rsd is not None:
            values = self._resolve_rsd_in(
                uow, user_id, list(ids), card_filter.rsd
            )
            ids = {
                card_id
                for card_id in ids
                if card_filter.rsd.matches(values.get(card_id))
            }
        return tuple(sorted(ids, key=str))

    def scope_card_ids(
        self,
        user_id: UserId,
        card_filter: CardFilter,
    ) -> tuple[CardId, ...]:
        with self._uow() as uow:
            return self.scope_card_ids_in(uow, user_id, card_filter)

    def scope_card_ids_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_filter: CardFilter,
    ) -> tuple[CardId, ...]:
        """Resolve a scope inside an existing read-only unit of work."""
        return self._scope_card_ids(uow, user_id, card_filter)

    def active_card_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> set[CardId]:
        """Return the ids that still have an active definition and note."""
        with self._uow() as uow:
            return set(uow.card_definitions.card_deck_map(user_id, card_ids))

    def card_membership(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> tuple[set[CardId], set[UUID], set[UUID]]:
        """Active, suspended, and buried sets in one unit of work.

        The session reconcile needs all three; asking separately opened three
        transactions on every state read.
        """
        ids = tuple(card_ids)
        if not ids:
            return set(), set(), set()
        with self._uow() as uow:
            active = set(uow.card_definitions.card_deck_map(user_id, ids))
            suspended = set(uow.suspensions.suspended_ids(user_id, ids))
            now, calendar = self._study_clock(uow, user_id)
            day = calendar.study_day(now)
            buried = set(
                uow.burials.buried_ids(
                    user_id,
                    ids,
                    on_day=day.value.isoformat(),
                )
            )
        return active, suspended, buried

    def preset_reschedule_scope(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        at: datetime | None = None,
    ) -> PresetRescheduleScope:
        """The preset's version, switch, and eligible-card preview."""
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            now, calendar = self._study_clock(uow, user_id)
            day = calendar.study_day(at or now)
            options = uow.preset_options.get(user_id, preset_id)
            counts = uow.card_definitions.count_preset_reschedule_scope(
                user_id,
                preset_id,
                on_day=day.value.isoformat(),
            )
            return PresetRescheduleScope(
                preset_id=preset_id,
                preset_version=int(preset.version),
                reschedule_on_change=bool(
                    options is not None and options.reschedule_on_change
                ),
                counts=counts,
            )

    def preset_reschedule_page(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        after: UUID | None,
        limit: int,
    ) -> tuple[CardId, ...]:
        """One keyset page of active REVIEW card ids under the preset."""
        with self._uow() as uow:
            return tuple(
                uow.card_definitions.list_review_card_ids_for_preset(
                    user_id,
                    preset_id,
                    after=after,
                    limit=limit,
                )
            )

    def preset_reschedule_guard(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> tuple[int, bool]:
        """The current preset version and switch, re-read between batches."""
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            options = uow.preset_options.get(user_id, preset_id)
            return int(preset.version), bool(
                options is not None and options.reschedule_on_change
            )

    def card_contexts(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> Mapping[CardId, CardContext]:
        with self._uow() as uow:
            return self.card_contexts_in(uow, user_id, card_ids)

    def card_contexts_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> Mapping[CardId, CardContext]:
        """Resolve deck context inside an existing read-only unit of work."""
        deck_map = uow.card_definitions.card_deck_map(user_id, card_ids)
        decks = {deck.id: deck for deck in uow.decks.list_for_user(user_id)}

        def nearest_override(deck_id: UUID) -> float | None:
            seen: set[UUID] = set()
            current: UUID | None = deck_id
            while current is not None and current not in seen:
                seen.add(current)
                deck = decks.get(current)
                if deck is None:
                    return None
                if deck.retention_override is not None:
                    return deck.retention_override
                current = deck.parent_id
            return None

        return {
            card_id: CardContext(
                card_id=card_id,
                deck_id=deck_id,
                deck_retention_override=nearest_override(deck_id),
            )
            for card_id, deck_id in deck_map.items()
        }

    def card_contents(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> Mapping[CardId, CardContent]:
        """Render card content, reusing it until authored content changes.

        The content (definition, template, note fields, options) carries no
        scheduling state, so a review does not invalidate it. Any note,
        note-type, option, or card-definition write bumps the content
        generation and clears the cache.
        """
        generation = retrieval_generation()
        if generation != self._card_contents_generation:
            self._card_contents.clear()
            self._card_contents_generation = generation
        missing = [
            card_id
            for card_id in card_ids
            if (user_id, card_id) not in self._card_contents
        ]
        if missing:
            self._card_contents.update(
                {
                    (user_id, card_id): content
                    for card_id, content in self._build_card_contents(
                        user_id,
                        missing,
                    ).items()
                }
            )
        return {
            card_id: content
            for card_id in card_ids
            if (content := self._card_contents.get((user_id, card_id)))
            is not None
        }

    def _build_card_contents(
        self,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> dict[CardId, CardContent]:
        with self._uow() as uow:
            definitions = uow.card_definitions.list_active_for_card_ids(
                user_id,
                card_ids,
            )
            if not definitions:
                return {}
            note_types = {
                note_type.id: note_type
                for note_type in uow.note_types.list_for_user(user_id)
            }
            note_ids = list(
                dict.fromkeys(definition.note_id for definition in definitions)
            )
            notes: dict[UUID, Note] = {
                note.id: note
                for note in uow.notes.get_many(user_id, note_ids)
            }
            options_by_note = uow.options.list_for_notes(user_id, list(notes))
            tags_by_note = uow.tags.list_for_notes(user_id, note_ids)
            deck_paths_by_id = deck_paths(tuple(uow.decks.list_for_user(user_id)))
            flags = uow.flags.get_many(
                user_id, [definition.fsrs_card_id for definition in definitions]
            )
            contents: dict[CardId, CardContent] = {}
            for definition in definitions:
                note = notes.get(definition.note_id)
                if note is None:
                    continue
                note_type = note_types.get(note.note_type_id)
                if note_type is None:
                    continue
                template = note_type.template(definition.template_key)
                options = (
                    options_by_note.get(note.id, ())
                    if note_type.supports_options
                    else ()
                )
                deck_path = deck_paths_by_id.get(note.deck_id, "")
                specials = {
                    "Tags": " ".join(tags_by_note.get(note.id, ())),
                    "Type": note_type.name,
                    "Deck": deck_path,
                    "Subdeck": deck_path.split("::")[-1] if deck_path else "",
                    "Card": template.name,
                    "CardFlag": f"flag{flags.get(definition.fsrs_card_id, 0)}",
                    "CardID": str(definition.fsrs_card_id),
                }
                contents[definition.fsrs_card_id] = build_card_content(
                    definition,
                    template,
                    note,
                    note_type,
                    options,
                    specials=specials,
                )
            return contents

    def note_options_changed_since(
        self,
        user_id: UserId,
        note_id: UUID,
        at: datetime,
    ) -> bool:
        with self._uow() as uow:
            latest = uow.options.max_updated_at(user_id, note_id)
        return latest is not None and latest > at

    # -- presets -----------------------------------------------------------

    def list_presets(self, user_id: UserId) -> Sequence[SchedulingPreset]:
        with self._uow() as uow:
            return tuple(uow.presets.list_for_user(user_id))

    def create_preset(
        self,
        user_id: UserId,
        *,
        name: str,
        desired_retention: float = 0.9,
        parameters: Sequence[float] | None = None,
        learning_steps: Sequence[int] | None = None,
        relearning_steps: Sequence[int] | None = None,
        maximum_interval: int = 36500,
        enable_fuzzing: bool = True,
        new_per_day: int = 20,
        reviews_per_day: int = 200,
    ) -> SchedulingPreset:
        now = self._clock.now_utc()
        base = SchedulerConfig()
        scheduler = SchedulerConfig(
            parameters=tuple(parameters) if parameters is not None else base.parameters,
            desired_retention=desired_retention,
            learning_steps=(
                tuple(timedelta(seconds=value) for value in learning_steps)
                if learning_steps is not None
                else base.learning_steps
            ),
            relearning_steps=(
                tuple(timedelta(seconds=value) for value in relearning_steps)
                if relearning_steps is not None
                else base.relearning_steps
            ),
            maximum_interval=maximum_interval,
            enable_fuzzing=enable_fuzzing,
        )
        preset = SchedulingPreset(
            id=PresetId(uuid4()),
            user_id=user_id,
            name=name,
            scheduler=scheduler,
            limits=DailyLimits(
                new_per_day=new_per_day,
                reviews_per_day=reviews_per_day,
            ),
            created_at=now,
            updated_at=now,
        )
        with self._uow() as uow:
            uow.presets.add(user_id, preset)
            uow.commit()
        return preset

    def update_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        expected_version: int,
        name: str | None = None,
        desired_retention: float | None = None,
        parameters: Sequence[float] | None = None,
        learning_steps: Sequence[int] | None = None,
        relearning_steps: Sequence[int] | None = None,
        maximum_interval: int | None = None,
        enable_fuzzing: bool | None = None,
        new_per_day: int | None = None,
        reviews_per_day: int | None = None,
    ) -> SchedulingPreset:
        now = self._clock.now_utc()
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            if preset.version != expected_version:
                raise ConcurrencyConflict(expected_version, preset.version)
            scheduler = preset.scheduler
            if parameters is not None:
                scheduler = replace(scheduler, parameters=tuple(parameters))
            if desired_retention is not None:
                scheduler = replace(scheduler, desired_retention=desired_retention)
            if learning_steps is not None:
                scheduler = replace(
                    scheduler,
                    learning_steps=tuple(timedelta(seconds=value) for value in learning_steps),
                )
            if relearning_steps is not None:
                scheduler = replace(
                    scheduler,
                    relearning_steps=tuple(
                        timedelta(seconds=value) for value in relearning_steps
                    ),
                )
            if maximum_interval is not None:
                scheduler = replace(scheduler, maximum_interval=maximum_interval)
            if enable_fuzzing is not None:
                scheduler = replace(scheduler, enable_fuzzing=enable_fuzzing)
            limits = preset.limits
            if new_per_day is not None or reviews_per_day is not None:
                limits = DailyLimits(
                    new_per_day=(
                        new_per_day if new_per_day is not None else limits.new_per_day
                    ),
                    reviews_per_day=(
                        reviews_per_day
                        if reviews_per_day is not None
                        else limits.reviews_per_day
                    ),
                )
            updated = replace(
                preset,
                name=name if name is not None else preset.name,
                scheduler=scheduler,
                limits=limits,
                updated_at=now,
            )
            saved = uow.presets.save(
                user_id,
                updated,
                expected_version=expected_version,
            )
            uow.commit()
            return saved

    def delete_preset(self, user_id: UserId, preset_id: UUID) -> None:
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            if any(
                deck.preset_id == preset_id
                for deck in uow.decks.list_for_user(user_id)
            ):
                raise PresetReferencedByDeck(preset_id)
            uow.presets.delete(
                user_id,
                PresetId(preset_id),
                expected_version=preset.version,
            )
            uow.commit()
        self._defaults_ready.discard(user_id)

    def optimization_status(
        self,
        user_id: UserId,
    ) -> Sequence[PresetOptimization]:
        with self._uow() as uow:
            return tuple(uow.optimizations.latest_for_user(user_id))

    def optimization_overview(
        self,
        user_id: UserId,
    ) -> Sequence[PresetOptimizationStatus]:
        now = self._clock.now_utc()
        with self._uow() as uow:
            presets = tuple(uow.presets.list_for_user(user_id))
            latest = {
                PresetId(optimization.preset_id): optimization
                for optimization in uow.optimizations.latest_for_user(user_id)
            }
            statuses: list[PresetOptimizationStatus] = []
            for preset in presets:
                review_count, card_count = uow.optimizations.review_stats(
                    user_id,
                    preset.id,
                )
                last = latest.get(preset.id)
                state: Literal["insufficient", "due", "waiting"]
                if review_count < MIN_OPTIMIZATION_REVIEWS:
                    state = "insufficient"
                elif last is None:
                    state = "due"
                elif (
                    review_count >= last.review_count * 2
                    and (now - last.created_at).days >= 30
                ):
                    state = "due"
                else:
                    state = "waiting"
                statuses.append(
                    PresetOptimizationStatus(
                        preset_id=preset.id,
                        review_count=review_count,
                        card_count=card_count,
                        state=state,
                        recommended=(
                            review_count >= RECOMMENDED_OPTIMIZATION_REVIEWS
                        ),
                        last_optimized_at=(
                            last.created_at if last is not None else None
                        ),
                        last_review_count=(
                            last.review_count if last is not None else None
                        ),
                    )
                )
            return tuple(statuses)

    def optimize_preset(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetOptimizationOutcome:
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            logs = tuple(
                uow.review_logs.list_for_user(
                    user_id,
                    preset_ids=(PresetId(preset_id),),
                )
            )
        try:
            fit = self._optimizer.optimize(
                logs,
                preset.scheduler.parameters,
            )
        except InsufficientReviewHistory as exc:
            return PresetOptimizationOutcome(
                preset_id=preset_id,
                status="skipped",
                review_count=len(logs),
                card_count=len({log.card_id for log in logs}),
                reason=str(exc),
            )
        now = self._clock.now_utc()
        scheduler = replace(preset.scheduler, parameters=fit.parameters)
        updated = replace(preset, scheduler=scheduler, updated_at=now)
        optimization = PresetOptimization(
            id=uuid4(),
            user_id=user_id,
            preset_id=preset_id,
            preset_version_before=preset.version,
            preset_version_after=preset.version + 1,
            review_count=fit.review_count,
            card_count=fit.card_count,
            duration_ms=fit.duration_ms,
            parameters=fit.parameters,
            previous_parameters=tuple(preset.scheduler.parameters),
            created_at=now,
        )
        with self._uow() as uow:
            uow.presets.save(
                user_id,
                updated,
                expected_version=preset.version,
            )
            uow.optimizations.add(user_id, optimization)
            uow.commit()
        return PresetOptimizationOutcome(
            preset_id=preset_id,
            status="optimized",
            review_count=fit.review_count,
            card_count=fit.card_count,
            optimization=optimization,
        )

    def optimize_all_presets(
        self,
        user_id: UserId,
    ) -> Sequence[PresetOptimizationOutcome]:
        return tuple(
            self.optimize_preset(user_id, preset.id)
            for preset in self.list_presets(user_id)
        )

    # -- preset options, leeches, and suspension --------------------------

    def get_preset_options(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetOptions:
        now = self._clock.now_utc()
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            stored = uow.preset_options.get(user_id, preset_id)
            if stored is not None:
                return stored
            return PresetOptions.defaults(user_id, preset_id, now)

    def update_preset_options(
        self,
        user_id: UserId,
        preset_id: UUID,
        *,
        expected_version: int,
        **changes: Any,
    ) -> PresetOptions:
        now = self._clock.now_utc()
        with self._uow() as uow:
            preset = uow.presets.get(user_id, PresetId(preset_id))
            if preset is None:
                raise PresetNotFound(preset_id)
            stored = uow.preset_options.get(user_id, preset_id)
            current = stored or PresetOptions.defaults(user_id, preset_id, now)
            if current.version != expected_version:
                raise ConcurrencyConflict(expected_version, current.version)
            values = {
                key: value
                for key, value in changes.items()
                if value is not None and key in current.__dataclass_fields__
            }
            if stored is None:
                updated = replace(
                    current,
                    **values,
                    version=1,
                    updated_at=now,
                )
                uow.preset_options.add(user_id, updated)
            else:
                updated = replace(current, **values, updated_at=now)
                updated = uow.preset_options.save(user_id, updated)
            uow.commit()
            return updated

    def is_card_suspended(self, user_id: UserId, card_id: UUID) -> bool:
        with self._uow() as uow:
            return uow.suspensions.is_suspended(user_id, card_id)

    def suspended_card_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> set[UUID]:
        with self._uow() as uow:
            return self.suspended_card_ids_in(uow, user_id, card_ids)

    def suspended_card_ids_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> set[UUID]:
        """Suspended ids inside an existing read-only unit of work."""
        found: set[UUID] = set()
        ids = list(card_ids)
        for index in range(0, len(ids), 400):
            found |= uow.suspensions.suspended_ids(
                user_id, ids[index : index + 400]
            )
        return found

    def suspend_card(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        reason: str = "manual",
    ) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                raise CardNotFound(card_id)
            uow.suspensions.suspend(
                user_id,
                card_id,
                reason=reason,
                now=now,
            )
            uow.commit()

    def unsuspend_card(self, user_id: UserId, card_id: UUID) -> None:
        with self._uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                raise CardNotFound(card_id)
            uow.suspensions.unsuspend(user_id, card_id)
            uow.commit()

    # -- card actions ------------------------------------------------------

    def _require_card(self, uow: ContentUnitOfWork, user_id: UserId, card_id: UUID) -> Card:
        card = uow.cards.get(user_id, CardId(card_id))
        if card is None:
            raise CardNotFound(card_id)
        return card

    def _active_card_ids(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_id: UUID,
    ) -> list[CardId]:
        return [
            definition.fsrs_card_id
            for definition in uow.card_definitions.list_active_for_note(user_id, note_id)
        ]

    def _study_clock(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
    ) -> tuple[datetime, Any]:
        settings = uow.settings.get(user_id)
        if settings is None:
            raise SettingsNotFound(user_id)
        return self._clock.now_utc(), settings.calendar

    def get_card_flag(self, user_id: UserId, card_id: UUID) -> int:
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            return uow.flags.get(user_id, card_id)

    def set_card_flag(self, user_id: UserId, card_id: UUID, flag: int) -> int:
        if not 0 <= flag <= 7:
            raise InvalidCardAction("A card flag must be between 0 and 7.")
        now = self._clock.now_utc()
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            uow.flags.set(user_id, card_id, flag, now=now)
            uow.commit()
            return flag

    # -- bulk actions -------------------------------------------------------

    def _require_cards(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> tuple[CardDefinition, ...]:
        """Every requested card must be an active definition owned by the user."""
        definitions = tuple(
            uow.card_definitions.list_active_for_card_ids(
                user_id,
                [CardId(card_id) for card_id in card_ids],
            )
        )
        found = {definition.fsrs_card_id for definition in definitions}
        for card_id in card_ids:
            if CardId(card_id) not in found:
                raise CardNotFound(card_id)
        return definitions

    def _require_notes(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> tuple[Note, ...]:
        notes: list[Note] = []
        for note_id in note_ids:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            notes.append(note)
        return tuple(notes)

    def _move_note_to_deck(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
        deck: Deck,
        *,
        now: datetime,
    ) -> None:
        """Move a note and retarget its cards.

        A deck move changes membership only: the note's content hash and
        revision stay put, and each existing card follows the target deck's
        preset. It deliberately does not regenerate cards, so a note whose
        templates changed since it was saved cannot lose cards on a move.
        """
        target_preset = PresetId(deck.preset_id)
        for definition in uow.card_definitions.list_active_for_note(
            user_id,
            note.id,
        ):
            card = uow.cards.get(user_id, definition.fsrs_card_id)
            if card is None or card.preset_id == target_preset:
                continue
            uow.cards.save(
                user_id,
                replace(card, preset_id=target_preset, updated_at=now),
                expected_version=card.version,
            )
        uow.notes.save(user_id, replace(note, deck_id=deck.id, updated_at=now))

    def _add_tags_to_note(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note: Note,
        requested: Sequence[str],
        *,
        now: datetime,
    ) -> tuple[str, ...]:
        """Add only missing tags; return the canonical tags the note gained."""
        current = tuple(uow.tags.list_for_note(user_id, note.id))
        present = set(current)
        missing = tuple(name for name in requested if name not in present)
        if not missing:
            return ()
        union = normalize_note_tags((*current, *missing))
        pairs = uow.tags.ensure(user_id, union, now=now)
        uow.tags.set_for_note(
            user_id,
            note.id,
            [tag_id for _name, tag_id in pairs],
        )
        content_hash = note_content_hash(note.note_type_key, note.fields, union)
        uow.notes.save(
            user_id,
            replace(
                note,
                content_hash=content_hash,
                revision=note.revision
                + (1 if content_hash != note.content_hash else 0),
                updated_at=now,
            ),
        )
        return missing

    def set_cards_flag(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
        flag: int,
    ) -> CardFlagBulkResult:
        if not 0 <= flag <= 7:
            raise InvalidCardAction("A card flag must be between 0 and 7.")
        wanted = tuple(dict.fromkeys(card_ids))
        now = self._clock.now_utc()
        changes: list[tuple[UUID, int]] = []
        with self._uow() as uow:
            self._require_cards(uow, user_id, wanted)
            for card_id in wanted:
                previous = uow.flags.get(user_id, card_id)
                if previous == flag:
                    continue
                changes.append((card_id, previous))
                uow.flags.set(user_id, card_id, flag, now=now)
            uow.commit()
        return CardFlagBulkResult(cards=len(changes), changes=tuple(changes))

    def move_notes_to_deck(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        deck_id: UUID,
    ) -> NoteDeckBulkResult:
        wanted = tuple(dict.fromkeys(note_ids))
        now = self._clock.now_utc()
        changes: list[tuple[UUID, UUID]] = []
        with self._uow() as uow:
            deck = self._require_deck(uow, user_id, deck_id)
            notes = self._require_notes(uow, user_id, wanted)
            for note in notes:
                if note.deck_id == deck.id:
                    continue
                changes.append((note.id, note.deck_id))
                self._move_note_to_deck(uow, user_id, note, deck, now=now)
            uow.commit()
        return NoteDeckBulkResult(notes=len(changes), changes=tuple(changes))

    def create_deck_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        *,
        name: str,
        preset_id: UUID,
        parent_id: UUID | None = None,
        position: int | None = None,
    ) -> Deck:
        """Create one deck inside an existing transaction.

        This is the proposal-approval path for organization batches. It applies
        the same preset/parent checks as :meth:`create_deck` but never commits,
        so a multi-deck batch is all-or-nothing with the batch status.
        """
        self._require_preset(uow, user_id, preset_id)
        if parent_id is not None:
            self._require_deck(uow, user_id, parent_id)
        now = self._clock.now_utc()
        deck = Deck(
            id=uuid4(),
            user_id=user_id,
            parent_id=parent_id,
            name=name,
            preset_id=preset_id,
            retention_override=None,
            position=(
                position
                if position is not None
                else uow.decks.max_position(user_id, parent_id) + 1
            ),
            created_at=now,
            updated_at=now,
        )
        uow.decks.add(user_id, deck)
        return deck

    def delete_deck_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        deck_id: UUID,
    ) -> None:
        """Soft-delete an empty, childless deck inside a transaction."""
        deck = self._require_deck(uow, user_id, deck_id)
        if uow.decks.count_active_children(user_id, deck_id):
            raise DeckHasChildren(deck_id)
        if uow.notes.list_for_user(user_id, deck_id=deck_id, limit=1):
            raise DeckHasNotes(deck_id)
        now = self._clock.now_utc()
        uow.decks.save(user_id, replace(deck, deleted_at=now, updated_at=now))
        self._defaults_ready.discard(user_id)

    def move_notes_in_uow(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        note_ids: Sequence[UUID],
        deck_id: UUID,
    ) -> tuple[tuple[UUID, UUID], ...]:
        """Move notes to one deck inside a transaction.

        Returns ``(note_id, previous_deck_id)`` for every note that changed, so
        a proposal can store the before state for undo.
        """
        deck = self._require_deck(uow, user_id, deck_id)
        notes = self._require_notes(
            uow,
            user_id,
            tuple(dict.fromkeys(note_ids)),
        )
        now = self._clock.now_utc()
        changes: list[tuple[UUID, UUID]] = []
        for note in notes:
            if note.deck_id == deck.id:
                continue
            changes.append((note.id, note.deck_id))
            self._move_note_to_deck(uow, user_id, note, deck, now=now)
        return tuple(changes)

    def add_tags_to_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
        tags: Sequence[str],
    ) -> NoteTagsBulkResult:
        wanted = tuple(dict.fromkeys(note_ids))
        now = self._clock.now_utc()
        changes: list[tuple[UUID, tuple[str, ...]]] = []
        with self._uow() as uow:
            pairs = uow.tags.ensure(user_id, tags, now=now)
            requested = tuple(dict.fromkeys(name for name, _tag_id in pairs))
            notes = self._require_notes(uow, user_id, wanted)
            for note in notes:
                gained = self._add_tags_to_note(
                    uow,
                    user_id,
                    note,
                    requested,
                    now=now,
                )
                if gained:
                    changes.append((note.id, gained))
            uow.commit()
        return NoteTagsBulkResult(notes=len(changes), changes=tuple(changes))

    def restore_cards_flag(
        self,
        user_id: UserId,
        items: Sequence[tuple[UUID, int]],
    ) -> int:
        """Undo a bulk flag write: restore each card's previous flag."""
        flags: dict[UUID, int] = {}
        for card_id, flag in items:
            if not 0 <= flag <= 7:
                raise InvalidCardAction("A card flag must be between 0 and 7.")
            if card_id in flags and flags[card_id] != flag:
                raise InvalidCardAction(
                    "a card appears twice with different flags"
                )
            flags[card_id] = flag
        wanted = tuple(flags)
        now = self._clock.now_utc()
        changed = 0
        with self._uow() as uow:
            self._require_cards(uow, user_id, wanted)
            for card_id in wanted:
                if uow.flags.get(user_id, card_id) == flags[card_id]:
                    continue
                uow.flags.set(user_id, card_id, flags[card_id], now=now)
                changed += 1
            uow.commit()
        return changed

    def restore_notes_deck(
        self,
        user_id: UserId,
        items: Sequence[tuple[UUID, UUID]],
    ) -> int:
        """Undo a bulk deck move by moving each note back to its prior deck."""
        targets: dict[UUID, UUID] = {}
        for note_id, deck_id in items:
            if note_id in targets and targets[note_id] != deck_id:
                raise InvalidNote(
                    "a note appears twice with different decks"
                )
            targets[note_id] = deck_id
        now = self._clock.now_utc()
        moved = 0
        with self._uow() as uow:
            decks = {
                deck_id: self._require_deck(uow, user_id, deck_id)
                for deck_id in dict.fromkeys(targets.values())
            }
            notes = self._require_notes(uow, user_id, tuple(targets))
            for note in notes:
                deck = decks[targets[note.id]]
                if note.deck_id == deck.id:
                    continue
                self._move_note_to_deck(uow, user_id, note, deck, now=now)
                moved += 1
            uow.commit()
        return moved

    def remove_tags_from_notes(
        self,
        user_id: UserId,
        items: Sequence[tuple[UUID, Sequence[str]]],
    ) -> int:
        """Undo a bulk tag add by removing exactly the tags it added."""
        removals: dict[UUID, list[str]] = {}
        for note_id, names in items:
            bucket = removals.setdefault(note_id, [])
            for name in names:
                canonical = canonical_tag(name)
                if canonical and canonical not in bucket:
                    bucket.append(canonical)
        now = self._clock.now_utc()
        changed = 0
        with self._uow() as uow:
            notes = self._require_notes(uow, user_id, tuple(removals))
            for note in notes:
                remove = set(removals[note.id])
                current = tuple(
                    uow.tags.list_pairs_for_note(user_id, note.id)
                )
                remaining = tuple(
                    (name, tag_id)
                    for name, tag_id in current
                    if canonical_tag(name) not in remove
                )
                if len(remaining) == len(current):
                    continue
                uow.tags.set_for_note(
                    user_id,
                    note.id,
                    [tag_id for _name, tag_id in remaining],
                )
                names = tuple(name for name, _tag_id in remaining)
                content_hash = note_content_hash(
                    note.note_type_key,
                    note.fields,
                    names,
                )
                uow.notes.save(
                    user_id,
                    replace(
                        note,
                        content_hash=content_hash,
                        revision=note.revision
                        + (1 if content_hash != note.content_hash else 0),
                        updated_at=now,
                    ),
                )
                changed += 1
            uow.commit()
        return changed

    def card_burial_until(self, user_id: UserId, card_id: UUID) -> str | None:
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            now, calendar = self._study_clock(uow, user_id)
            day = calendar.study_day(now)
            return uow.burials.until_day(
                user_id,
                card_id,
                on_day=day.value.isoformat(),
            )

    def buried_card_ids(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> set[UUID]:
        if not card_ids:
            return set()
        with self._uow() as uow:
            return self.buried_card_ids_in(uow, user_id, card_ids)

    def buried_card_ids_in(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> set[UUID]:
        """Actively buried ids inside an existing read-only unit of work."""
        if not card_ids:
            return set()
        now, calendar = self._study_clock(uow, user_id)
        day = calendar.study_day(now)
        found: set[UUID] = set()
        ids = list(card_ids)
        for index in range(0, len(ids), 400):
            found |= uow.burials.buried_ids(
                user_id,
                ids[index : index + 400],
                on_day=day.value.isoformat(),
            )
        return found

    def _bury(self, uow: ContentUnitOfWork, user_id: UserId, card_ids: Sequence[CardId]) -> None:
        now, calendar = self._study_clock(uow, user_id)
        day = calendar.study_day(now)
        until_day = calendar.add_days(day, 1).value.isoformat()
        for card_id in card_ids:
            uow.burials.bury(user_id, card_id, now=now, until_day=until_day)

    def bury_card(self, user_id: UserId, card_id: UUID) -> None:
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            self._bury(uow, user_id, (CardId(card_id),))
            uow.commit()

    def skip_card(self, user_id: UserId, card_id: UUID, count: int) -> None:
        """Defer the card until ``count`` more reviews are graded today.

        Only ordering is affected: no card field or review log changes, and the
        skip expires when the study day changes.
        """
        if not 1 <= count <= MAX_SKIP_COUNT:
            raise InvalidCardAction(
                f"Skip must be between 1 and {MAX_SKIP_COUNT} cards."
            )
        now = self._clock.now_utc()
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            calendar = settings.calendar
            day = calendar.study_day(now)
            grades_today = uow.skips.grade_count_on_day(user_id, day)
            uow.skips.skip(
                user_id,
                card_id,
                study_day=day.value.isoformat(),
                after_grade_count=grades_today + count,
                created_at=now,
            )
            uow.commit()

    def bury_review_siblings(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        log_id: UUID,
        state_before: State,
        interday: bool,
        study_day: StudyDay,
    ) -> None:
        """Bury the reviewed card's same-note siblings for the preset class.

        ``NEW`` covers other new cards, ``REVIEW`` covers other review cards,
        and an interday learning grade covers other learning cards whose step
        was scheduled on an earlier day. The reviewed card is never buried.
        """
        with self._uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                return
            options = uow.preset_options.get(user_id, card.preset_id)
            if options is None:
                return
            lookups = uow.card_definitions.list_active_for_card_ids(
                user_id,
                (CardId(card_id),),
            )
            if not lookups:
                return
            note_id = lookups[0].note_id
            settings = uow.settings.get(user_id)
            if settings is None:
                return
            calendar = settings.calendar
            sibling_ids = [
                definition.fsrs_card_id
                for definition in uow.card_definitions.list_active_for_note(
                    user_id,
                    note_id,
                )
                if definition.fsrs_card_id != CardId(card_id)
            ]
            if not sibling_ids:
                return
            siblings = {
                sibling.id: sibling
                for sibling in cast(BatchCardRepository, uow.cards).get_many(
                    user_id, sibling_ids
                )
            }
            targets: list[CardId] = []
            if state_before is State.NEW and options.bury_new_siblings:
                targets = [
                    sibling_id
                    for sibling_id in sibling_ids
                    if sibling_id in siblings
                    and siblings[sibling_id].state is State.NEW
                ]
            elif state_before is State.REVIEW and options.bury_review_siblings:
                targets = [
                    sibling_id
                    for sibling_id in sibling_ids
                    if sibling_id in siblings
                    and siblings[sibling_id].state is State.REVIEW
                ]
            elif (
                state_before in (State.LEARNING, State.RELEARNING)
                and interday
                and options.bury_interday_learning_siblings
            ):
                for sibling_id in sibling_ids:
                    sibling = siblings.get(sibling_id)
                    if (
                        sibling is not None
                        and sibling.state in (State.LEARNING, State.RELEARNING)
                        and sibling.last_review is not None
                        and calendar.study_day(sibling.last_review) < study_day
                    ):
                        targets.append(sibling_id)
            if not targets:
                return
            now = self._clock.now_utc()
            until_day = calendar.add_days(study_day, 1).value.isoformat()
            for sibling_id in targets:
                uow.burials.bury(
                    user_id,
                    sibling_id,
                    now=now,
                    until_day=until_day,
                    reason="auto",
                    source_log_id=log_id,
                )
            uow.commit()

    def bury_note(self, user_id: UserId, note_id: UUID) -> None:
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            self._bury(uow, user_id, self._active_card_ids(uow, user_id, note_id))
            uow.commit()

    def unbury_card(self, user_id: UserId, card_id: UUID) -> None:
        with self._uow() as uow:
            self._require_card(uow, user_id, card_id)
            uow.burials.unbury(user_id, card_id)
            uow.commit()

    def suspend_note(self, user_id: UserId, note_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            for card_id in self._active_card_ids(uow, user_id, note_id):
                uow.suspensions.suspend(
                    user_id,
                    card_id,
                    reason="manual",
                    now=now,
                )
            uow.commit()

    def unsuspend_note(self, user_id: UserId, note_id: UUID) -> None:
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            for card_id in self._active_card_ids(uow, user_id, note_id):
                uow.suspensions.unsuspend(user_id, card_id)
            uow.commit()

    def reset_card(self, user_id: UserId, card_id: UUID) -> None:
        """Return a card to the new queue; review logs stay append-only."""

        now = self._clock.now_utc()
        with self._uow() as uow:
            card = self._require_card(uow, user_id, card_id)
            reset = replace(
                card,
                state=State.NEW,
                step=0,
                stability=None,
                difficulty=None,
                due=now,
                last_review=None,
                reps=0,
                lapses=0,
                updated_at=now,
            )
            uow.cards.save(user_id, reset, expected_version=card.version)
            uow.burials.unbury(user_id, card_id)
            uow.skips.clear(user_id, card_id)
            uow.commit()

    def reschedule_card(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        days: int | None = None,
        due_date: str | None = None,
    ) -> tuple[datetime, Literal["postponed", "advanced", "unchanged"], int]:
        """Move a reviewed card to an absolute study day.

        ``days`` is counted from today's study day. The card's own due day is
        only read to classify the move: a later target is a postponement, an
        earlier target is an advance, and the same day is a no-op. Only ``due``
        changes; stability, difficulty, steps, and the review log stay
        untouched. New cards have no review due date and are rejected.
        """

        if (days is None) == (due_date is None):
            raise InvalidCardAction("Provide either days or a date, not both.")
        if days is not None and days < 0:
            raise InvalidCardAction("Days must be zero or positive.")
        now = self._clock.now_utc()
        with self._uow() as uow:
            card = self._require_card(uow, user_id, card_id)
            if card.state is State.NEW:
                raise InvalidCardAction(
                    "A new card has no review due date; reschedule it after it enters learning."
                )
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            calendar = settings.calendar
            today = calendar.study_day(now)
            if days is not None:
                target = calendar.add_days(today, days)
            else:
                try:
                    target = StudyDay(date.fromisoformat(due_date or ""))
                except ValueError as exc:
                    raise InvalidCardAction(
                        "A due date must use the YYYY-MM-DD format."
                    ) from exc
            if target.value < today.value:
                raise InvalidCardAction(
                    "A reschedule target cannot be before today's study day."
                )
            new_due = calendar.day_start(target)
            old_day = calendar.study_day(card.due)
            count = uow.schedule_changes.count_for_card(
                user_id,
                card_id,
                kind="postponed",
            )
            if target.value == old_day.value:
                # Keep a learning card's exact due instant when the study day
                # does not change.
                return card.due, "unchanged", count
            kind: Literal["postponed", "advanced"] = (
                "postponed" if target.value > old_day.value else "advanced"
            )
            moved = abs((target.value - old_day.value).days)
            count = uow.schedule_changes.add(
                user_id,
                card_id,
                kind=kind,
                old_due=card.due,
                new_due=new_due,
                days=moved,
                created_at=now,
            )
            updated = replace(card, due=new_due, updated_at=now)
            uow.cards.save(user_id, updated, expected_version=card.version)
            uow.burials.unbury(user_id, card_id)
            uow.skips.clear(user_id, card_id)
            uow.commit()
            return new_due, kind, count

    def reschedule_context(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> tuple[date, date, int, int, int]:
        """Server-computed study-day context for the reschedule dialog.

        The frontend must not re-derive the study day or the day-start rule, so
        the dialog asks for today, the card's due day, and their difference.
        """

        now = self._clock.now_utc()
        with self._uow() as uow:
            card = self._require_card(uow, user_id, card_id)
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            calendar = settings.calendar
            today = calendar.study_day(now)
            due_day = calendar.study_day(card.due)
            return (
                today.value,
                due_day.value,
                (due_day.value - today.value).days,
                int(card.state),
                self._resolve_card_importance_in_uow(uow, user_id, card_id).tier,
            )

    def set_note_marked(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        marked: bool,
    ) -> tuple[str, ...]:
        now = self._clock.now_utc()
        with self._uow() as uow:
            note = uow.notes.get(user_id, note_id)
            if note is None:
                raise NoteNotFound(note_id)
            current = list(uow.tags.list_for_note(user_id, note_id))
            wanted = [name for name in current if name != "marked"]
            if marked:
                wanted.append("marked")
            if wanted == current:
                return tuple(current)
            pairs = uow.tags.ensure(user_id, wanted, now=now)
            uow.tags.set_for_note(
                user_id,
                note_id,
                [tag_id for _name, tag_id in pairs],
            )
            uow.commit()
            return tuple(name for name, _tag_id in pairs)

    def apply_leech_action(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        lapses: int,
    ) -> str | None:
        """Apply the preset leech action after a lapse; return the action used."""

        now = self._clock.now_utc()
        with self._uow() as uow:
            card = uow.cards.get(user_id, CardId(card_id))
            if card is None:
                return None
            options = uow.preset_options.get(user_id, card.preset_id)
            if options is None:
                options = PresetOptions.defaults(user_id, card.preset_id, now)
            threshold = options.leech_threshold
            if threshold <= 0 or lapses < threshold:
                return None
            interval = max(1, threshold // 2)
            if lapses != threshold and (lapses - threshold) % interval != 0:
                return None
            definition = uow.card_definitions.find_active_by_fsrs_card(
                user_id,
                CardId(card_id),
            )
            if definition is None:
                return None
            if options.leech_action == "suspend":
                uow.suspensions.suspend(
                    user_id,
                    card_id,
                    reason="leech",
                    now=now,
                )
                uow.commit()
                return "suspend"
            existing = list(uow.tags.list_for_note(user_id, definition.note_id))
            if "leech" in existing:
                # Nothing changed, so undo must leave the tag alone.
                return "tag_present"
            ensured = uow.tags.ensure(user_id, (*existing, "leech"), now=now)
            uow.tags.set_for_note(
                user_id,
                definition.note_id,
                [tag_id for _, tag_id in ensured],
            )
            uow.commit()
            return "tag"

    def reverse_leech_action(
        self,
        user_id: UserId,
        card_id: UUID,
        action: str | None,
    ) -> None:
        """Undo exactly the automatic leech side effect recorded by a review.

        Suspension is removed only while it is still the leech suspension; a
        tag is removed only when the review added it. Manual changes made after
        the review therefore survive an undo.
        """

        if action == "suspend":
            with self._uow() as uow:
                if uow.suspensions.reason_for(user_id, card_id) != "leech":
                    return
                uow.suspensions.unsuspend(user_id, card_id)
                uow.commit()
            return
        if action != "tag":
            return
        now = self._clock.now_utc()
        with self._uow() as uow:
            definition = uow.card_definitions.find_active_by_fsrs_card(
                user_id,
                CardId(card_id),
            )
            if definition is None:
                return
            existing = list(uow.tags.list_for_note(user_id, definition.note_id))
            if "leech" not in existing:
                return
            wanted = [name for name in existing if name != "leech"]
            pairs = uow.tags.ensure(user_id, wanted, now=now)
            uow.tags.set_for_note(
                user_id,
                definition.note_id,
                [tag_id for _name, tag_id in pairs],
            )
            uow.commit()

    # -- settings ----------------------------------------------------------

    def get_settings(self, user_id: UserId) -> UserSettings:
        with self._uow() as uow:
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            return settings

    def get_retention_options(self, user_id: UserId) -> tuple[float, ...]:
        with self._uow() as uow:
            values = uow.retention_options.list_for_user(user_id)
        return values or DEFAULT_RETENTION_OPTIONS

    def get_rating_keys(self, user_id: UserId) -> dict[int, str]:
        with self._uow() as uow:
            bindings = uow.rating_keys.list_for_user(user_id)
        return bindings or dict(DEFAULT_RATING_KEYS)

    def get_suggestion_settings(self, user_id: UserId) -> SuggestionSettings:
        with self._uow() as uow:
            stored = uow.suggestion_settings.get_for_user(user_id)
        return stored or DEFAULT_SUGGESTION_SETTINGS

    def get_browser_settings(self, user_id: UserId) -> BrowserSettings:
        with self._uow() as uow:
            stored = uow.browser_settings.get_for_user(user_id)
        return stored or DEFAULT_BROWSER_SETTINGS

    def _save_browser_settings(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        patch: BrowserSettingsPatch,
    ) -> None:
        current = (
            uow.browser_settings.get_for_user(user_id)
            or DEFAULT_BROWSER_SETTINGS
        )
        merged = merge_browser_settings(current, patch)
        uow.browser_settings.upsert_for_user(
            user_id,
            merged,
            updated_at=self._clock.now_utc(),
        )

    def _save_suggestion_settings(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        patch: SuggestionSettingsPatch,
    ) -> None:
        current = (
            uow.suggestion_settings.get_for_user(user_id)
            or DEFAULT_SUGGESTION_SETTINGS
        )
        merged = merge_suggestion_settings(current, patch)
        uow.suggestion_settings.upsert_for_user(
            user_id,
            merged,
            updated_at=self._clock.now_utc(),
        )

    def _save_rating_keys(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        bindings: Mapping[int, str],
    ) -> None:
        if set(bindings) != set(DEFAULT_RATING_KEYS):
            raise InvalidSettings("Bind a key for each of the four ratings.")
        keys = list(bindings.values())
        for key in keys:
            if not isinstance(key, str) or len(key) != 1:
                raise InvalidSettings("Each rating key must be a single character.")
            if key.isspace():
                raise InvalidSettings("Rating keys cannot be spaces.")
            if not key.isprintable():
                raise InvalidSettings("Rating keys must be printable characters.")
        if len({key.lower() for key in keys}) != len(keys):
            raise InvalidSettings("Each rating needs a different key.")
        uow.rating_keys.replace_for_user(
            user_id,
            {rating: key.lower() for rating, key in bindings.items()},
        )

    def _save_retention_options(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        values: Sequence[float],
    ) -> None:
        if not 1 <= len(values) <= 5:
            raise InvalidSettings("Provide between one and five retention choices.")
        percents: list[int] = []
        for value in values:
            percent = round(value * 100)
            if abs(value * 100 - percent) > 1e-6:
                raise InvalidSettings("Retention choices must be whole percentages.")
            if not round(MIN_RETENTION * 100) <= percent <= round(MAX_RETENTION * 100):
                raise InvalidSettings("Retention choices must be between 80% and 97%.")
            percents.append(percent)
        if len(set(percents)) != len(percents):
            raise InvalidSettings("Retention choices must be distinct.")
        uow.retention_options.replace_for_user(
            user_id,
            tuple(sorted(percent / 100 for percent in percents)),
        )

    def update_settings(
        self,
        user_id: UserId,
        *,
        expected_version: int,
        timezone: str | None = None,
        day_start_hour: int | None = None,
        default_preset_id: UUID | None = None,
        change_default_preset: bool = False,
        retention_options: Sequence[float] | None = None,
        rating_keys: Mapping[int, str] | None = None,
        suggestion_settings: SuggestionSettingsPatch | None = None,
        browser_settings: BrowserSettingsPatch | None = None,
    ) -> UserSettings:
        with self._uow() as uow:
            settings = uow.settings.get(user_id)
            if settings is None:
                raise SettingsNotFound(user_id)
            if settings.version != expected_version:
                raise ConcurrencyConflict(expected_version, settings.version)
            if change_default_preset and default_preset_id is not None:
                self._require_preset(uow, user_id, default_preset_id)
            if retention_options is not None:
                self._save_retention_options(uow, user_id, retention_options)
            if rating_keys is not None:
                self._save_rating_keys(uow, user_id, rating_keys)
            if suggestion_settings is not None:
                self._save_suggestion_settings(uow, user_id, suggestion_settings)
            if browser_settings is not None:
                self._save_browser_settings(uow, user_id, browser_settings)
            updated = replace(
                settings,
                timezone=timezone if timezone is not None else settings.timezone,
                day_start_hour=(
                    day_start_hour
                    if day_start_hour is not None
                    else settings.day_start_hour
                ),
                default_preset_id=(
                    PresetId(default_preset_id)
                    if change_default_preset and default_preset_id is not None
                    else (
                        None
                        if change_default_preset
                        else settings.default_preset_id
                    )
                ),
            )
            saved = uow.settings.save(updated, expected_version=expected_version)
            uow.commit()
            return saved

    # -- groups ------------------------------------------------------------

    def _require_group(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        group_id: UUID,
    ) -> Group:
        group = uow.groups.get(user_id, group_id)
        if group is None:
            raise GroupNotFound(group_id)
        return group

    def list_groups(self, user_id: UserId) -> Sequence[Group]:
        with self._uow() as uow:
            return tuple(uow.groups.list_for_user(user_id))

    def get_group(self, user_id: UserId, group_id: UUID) -> Group:
        with self._uow() as uow:
            return self._require_group(uow, user_id, group_id)

    def create_group(
        self,
        user_id: UserId,
        *,
        name: str,
        kind: GroupKind,
        filter_json: Mapping[str, Any],
        retention_override: float | None = None,
    ) -> Group:
        version, normalized = _normalize_filter(filter_json)
        now = self._clock.now_utc()
        group = Group(
            id=uuid4(),
            user_id=user_id,
            name=name,
            kind=kind,
            filter_schema_version=version,
            filter_json=normalized,
            retention_override=retention_override,
            created_at=now,
            updated_at=now,
        )
        with self._uow() as uow:
            uow.groups.add(user_id, group)
            uow.commit()
        return group

    def update_group(
        self,
        user_id: UserId,
        group_id: UUID,
        *,
        name: str | None = None,
        filter_json: Mapping[str, Any] | None = None,
        retention_override: float | None = None,
        change_retention: bool = False,
    ) -> Group:
        now = self._clock.now_utc()
        with self._uow() as uow:
            group = self._require_group(uow, user_id, group_id)
            version = group.filter_schema_version
            normalized = dict(group.filter_json)
            if filter_json is not None:
                version, normalized = _normalize_filter(filter_json)
            updated = replace(
                group,
                name=name if name is not None else group.name,
                filter_schema_version=version,
                filter_json=normalized,
                retention_override=(
                    retention_override if change_retention else group.retention_override
                ),
                updated_at=now,
            )
            uow.groups.save(user_id, updated)
            uow.commit()
            return updated

    def delete_group(self, user_id: UserId, group_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._uow() as uow:
            group = self._require_group(uow, user_id, group_id)
            uow.groups.set_members(user_id, group_id, [])
            uow.groups.save(user_id, replace(group, deleted_at=now, updated_at=now))
            uow.commit()

    def set_group_members(
        self,
        user_id: UserId,
        group_id: UUID,
        card_ids: Sequence[UUID],
    ) -> Group:
        with self._uow() as uow:
            group = self._require_group(uow, user_id, group_id)
            if group.kind != "snapshot":
                raise InvalidGroup("only snapshot groups store card members")
            validated: list[CardId] = []
            for raw_id in card_ids:
                card_id = CardId(raw_id)
                definition = uow.card_definitions.find_active_by_fsrs_card(
                    user_id,
                    card_id,
                )
                if definition is None:
                    raise CardDefinitionNotFound(raw_id)
                validated.append(card_id)
            uow.groups.set_members(user_id, group_id, validated)
            uow.commit()
        return self.get_group(user_id, group_id)

    # -- weight profiles ---------------------------------------------------

    def _validate_weights(
        self,
        uow: ContentUnitOfWork,
        user_id: UserId,
        weights: Mapping[UUID, int],
    ) -> dict[UUID, int]:
        cleaned: dict[UUID, int] = {}
        for deck_id, weight in weights.items():
            if not isinstance(weight, int) or isinstance(weight, bool):
                raise InvalidWeightProfile("weights must be integers")
            if not 0 <= weight <= 1000:
                raise InvalidWeightProfile("weights must be 0..1000 tenths")
            deck = uow.decks.get(user_id, deck_id)
            if deck is None or deck.deleted_at is not None:
                raise DeckNotFound(deck_id)
            cleaned[deck_id] = weight
        return cleaned

    def list_weight_profiles(self, user_id: UserId) -> Sequence[WeightProfile]:
        with self._uow() as uow:
            return tuple(uow.weight_profiles.list_for_user(user_id))

    def get_weight_profile(self, user_id: UserId, profile_id: UUID) -> WeightProfile:
        with self._uow() as uow:
            profile = uow.weight_profiles.get(user_id, profile_id)
            if profile is None:
                raise WeightProfileNotFound(profile_id)
            return profile

    def create_weight_profile(
        self,
        user_id: UserId,
        *,
        name: str,
        weights: Mapping[UUID, int],
    ) -> WeightProfile:
        now = self._clock.now_utc()
        with self._uow() as uow:
            cleaned = self._validate_weights(uow, user_id, weights)
            profile = WeightProfile(
                id=uuid4(),
                user_id=user_id,
                name=name,
                weights=cleaned,
                created_at=now,
                updated_at=now,
            )
            if any(
                existing.name.casefold() == profile.name.casefold()
                for existing in uow.weight_profiles.list_for_user(user_id)
            ):
                raise DuplicateName("weight profile", profile.name)
            uow.weight_profiles.add(user_id, profile)
            uow.commit()
            return profile

    def update_weight_profile(
        self,
        user_id: UserId,
        profile_id: UUID,
        *,
        name: str | None = None,
        weights: Mapping[UUID, int] | None = None,
    ) -> WeightProfile:
        now = self._clock.now_utc()
        with self._uow() as uow:
            profile = uow.weight_profiles.get(user_id, profile_id)
            if profile is None:
                raise WeightProfileNotFound(profile_id)
            cleaned = (
                self._validate_weights(uow, user_id, weights)
                if weights is not None
                else dict(profile.weights)
            )
            updated = replace(
                profile,
                name=name if name is not None else profile.name,
                weights=cleaned,
                updated_at=now,
            )
            if any(
                existing.id != profile_id
                and existing.name.casefold() == updated.name.casefold()
                for existing in uow.weight_profiles.list_for_user(user_id)
            ):
                raise DuplicateName("weight profile", updated.name)
            uow.weight_profiles.save(user_id, updated)
            uow.commit()
            return updated

    def delete_weight_profile(self, user_id: UserId, profile_id: UUID) -> None:
        with self._uow() as uow:
            profile = uow.weight_profiles.get(user_id, profile_id)
            if profile is None:
                raise WeightProfileNotFound(profile_id)
            uow.weight_profiles.delete(user_id, profile_id)
            uow.commit()
