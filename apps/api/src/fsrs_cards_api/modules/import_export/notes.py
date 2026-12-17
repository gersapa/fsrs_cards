"""The shared note import engine.

CSV rows, Library JSON notes, and archive records all become ``IncomingNote``
values and run through the same matching, merge, and report rules.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Literal
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import (
    InvalidImportance,
    InvalidNote,
    NoteTypeNotFound,
)
from fsrs_cards_api.modules.content.hashing import canonical_tag, note_content_hash
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteGuidEntry,
    NoteImportCandidate,
    NoteOptionInput,
    NoteType,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.multiple_choice import (
    choice_number,
    choice_spec,
    derive_options,
    normalize_fields,
    parse_correct,
    strip_letter_prefix,
)
from fsrs_cards_api.modules.content.ports import ContentUnitOfWork
from fsrs_cards_api.modules.content.service import ContentService, CreatedNote
from fsrs_cards_api.modules.content.validation import validate_note_fields

from .errors import InvalidImportRequest
from .identity import ImportCandidateIndex

logger = logging.getLogger(__name__)

# Rows applied per transaction. Each row keeps its own savepoint, so one bad
# row rolls back alone; the chunk reuses the note-type catalogue and commits
# once, and the browser projection rebuilds all dirty notes together.
_IMPORT_CHUNK = 200

MAX_ERRORS = 100
MIN_RETENTION = 0.80
MAX_RETENTION = 0.97

ImportAction = Literal["new", "updated", "skipped", "failed"]


@dataclass(frozen=True, slots=True)
class ImportIssue:
    code: str
    message: str
    row: int | None = None
    column: int | None = None
    field: str | None = None


@dataclass(frozen=True, slots=True)
class ImportDetail:
    """One row of the unified import log."""

    row: int | None
    action: ImportAction
    note_id: UUID | None = None
    guid: str | None = None
    note_type: str | None = None
    deck: str | None = None
    code: str | None = None
    message: str | None = None


@dataclass(frozen=True, slots=True)
class ImportReport:
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    ignored: int = 0
    skipped: int = 0
    total_rows: int = 0
    cards_added: int = 0
    errors: tuple[ImportIssue, ...] = ()
    warnings: tuple[ImportIssue, ...] = ()
    errors_total: int = 0
    source_filled: int = 0
    source_replaced: int = 0
    source_kept: int = 0
    source_missing: int = 0
    # Old priority values that were discarded and reset to tier c.
    importance_reset: int = 0
    cancelled: bool = False
    details: tuple[ImportDetail, ...] = ()

    @property
    def errors_truncated(self) -> bool:
        return self.errors_total > len(self.errors)

    def merge(self, other: ImportReport) -> ImportReport:
        errors = (*self.errors, *other.errors)[:MAX_ERRORS]
        warnings = (*self.warnings, *other.warnings)
        return ImportReport(
            added=self.added + other.added,
            updated=self.updated + other.updated,
            unchanged=self.unchanged + other.unchanged,
            ignored=self.ignored + other.ignored,
            skipped=self.skipped + other.skipped,
            total_rows=self.total_rows + other.total_rows,
            cards_added=self.cards_added + other.cards_added,
            errors=errors,
            warnings=warnings,
            errors_total=self.errors_total + other.errors_total,
            source_filled=self.source_filled + other.source_filled,
            source_replaced=self.source_replaced + other.source_replaced,
            source_kept=self.source_kept + other.source_kept,
            source_missing=self.source_missing + other.source_missing,
            importance_reset=self.importance_reset + other.importance_reset,
            cancelled=self.cancelled or other.cancelled,
            details=(*self.details, *other.details),
        )


@dataclass(frozen=True, slots=True)
class IncomingNote:
    fields: dict[str, str]
    guid: str | None = None
    tags: tuple[str, ...] = ()
    # Explicit note importance tier (1-3); None inherits the deck chain.
    importance: int | None = None
    # Applied only when this row creates a new note and no explicit tier was
    # supplied (for example a CSV with no importance column).
    default_importance: int | None = None
    retention: float | None = None
    options: tuple[NoteOptionInput, ...] | None = None
    revision: int | None = None
    content_hash: str | None = None
    row: int | None = None
    # Per-row destination resolved from a mixed table. When omitted the run's
    # default note type and deck apply.
    note_type_key: str | None = None
    deck_id: UUID | None = None
    deck_path: str | None = None


@dataclass(frozen=True, slots=True)
class NoteImportOptions:
    note_type_key: str
    deck_id: UUID
    existing_notes: str = "update"
    match_scope: str = "notetype"
    tag_all: tuple[str, ...] = ()
    tag_updated: tuple[str, ...] = ()
    default_retention: float | None = None
    source_default: str | None = None
    replace_existing_source: bool = False
    # Library JSON and `.fsz` carry stored (already normalized) choice text;
    # CSV and `.fszc` carry authoring prefixes that must be checked.
    stored_choices: bool = False
    # Default deck path for rows that do not carry one.
    deck_path: str | None = None
    create_missing_decks: bool = True
    # One UnitOfWork for the whole run: row savepoints skip bad rows and any
    # cancel/fatal error rolls back every row.
    single_transaction: bool = False
    # Archive merge "If newer": only update a matched note when the incoming
    # revision is strictly newer than the local one.
    update_only_if_newer: bool = False


@dataclass(slots=True)
class _ReportBuilder:
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    ignored: int = 0
    skipped: int = 0
    total_rows: int = 0
    cards_added: int = 0
    errors: list[ImportIssue] = field(default_factory=list)
    warnings: list[ImportIssue] = field(default_factory=list)
    errors_total: int = 0
    source_filled: int = 0
    source_replaced: int = 0
    source_kept: int = 0
    source_missing: int = 0
    importance_reset: int = 0
    cancelled: bool = False
    details: list[ImportDetail] = field(default_factory=list)

    def error(
        self,
        code: str,
        message: str,
        *,
        row: int | None = None,
        column: int | None = None,
        field: str | None = None,
        note_type: str | None = None,
        deck: str | None = None,
    ) -> None:
        self.errors_total += 1
        if len(self.errors) < MAX_ERRORS:
            self.errors.append(
                ImportIssue(
                    code=code,
                    message=message,
                    row=row,
                    column=column,
                    field=field,
                )
            )
        self.details.append(
            ImportDetail(
                row=row,
                action="failed",
                note_type=note_type,
                deck=deck,
                code=code,
                message=message,
            )
        )

    def warning(
        self,
        code: str,
        message: str,
        *,
        row: int | None = None,
    ) -> None:
        self.warnings.append(
            ImportIssue(code=code, message=message, row=row)
        )

    def detail(self, detail: ImportDetail) -> None:
        self.details.append(detail)

    def build(self) -> ImportReport:
        return ImportReport(
            added=self.added,
            updated=self.updated,
            unchanged=self.unchanged,
            ignored=self.ignored,
            skipped=self.skipped,
            total_rows=self.total_rows,
            cards_added=self.cards_added,
            errors=tuple(self.errors),
            warnings=tuple(self.warnings),
            errors_total=self.errors_total,
            source_filled=self.source_filled,
            source_replaced=self.source_replaced,
            source_kept=self.source_kept,
            source_missing=self.source_missing,
            importance_reset=self.importance_reset,
            cancelled=self.cancelled,
            details=tuple(self.details),
        )


def _normalize_existing_notes(value: str) -> str:
    return "ignore" if value == "preserve" else value


def _normalize_tags(tags: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(
        canonical_tag(tag)
        for tag in tags
        if tag.strip()
    )


_HTML_TAGS = re.compile(r"<[^>]*>")
_WHITESPACE = re.compile(r"\s+")
_PROGRESS_LABEL_LIMIT = 120


def _progress_label(fields: dict[str, str], first_field: str) -> str | None:
    raw = (fields.get("question_id") or fields.get(first_field) or "").strip()
    if not raw:
        return None
    text = _WHITESPACE.sub(" ", _HTML_TAGS.sub(" ", raw)).strip()
    return text[:_PROGRESS_LABEL_LIMIT] or None


def _validate_importance(value: int | None) -> None:
    if value is not None and not 1 <= value <= 3:
        raise InvalidImportance(value)


def _validate_retention(value: float | None) -> None:
    if value is not None and not MIN_RETENTION <= value <= MAX_RETENTION:
        raise InvalidNote("retention must be between 80% and 97%")


def _normalize_incoming_choices(
    note_type: NoteType,
    fields: dict[str, str],
) -> dict[str, str]:
    spec = choice_spec(note_type)
    if spec is None:
        return fields
    normalized = dict(fields)
    for name in spec.fields:
        number = choice_number(name)
        if number is not None and name in normalized:
            normalized[name] = strip_letter_prefix(
                normalized[name], number, strict=True
            )
    if spec.correct_field in normalized:
        letters = parse_correct(
            normalized[spec.correct_field], strict=True
        )
        normalized[spec.correct_field] = ",".join(letters)
    return normalized


def _complete_fields(
    note_type: NoteType,
    values: dict[str, str],
) -> dict[str, str]:
    complete = validate_note_fields(note_type, values)
    if choice_spec(note_type) is not None:
        complete = normalize_fields(note_type, complete)
        derive_options(note_type, complete)
    return complete


def _candidate_from_summary(
    summary: CreatedNote,
) -> NoteImportCandidate:
    """The same candidate a full note read would produce, from the write values."""
    return NoteImportCandidate(
        note_id=summary.note_id,
        guid=summary.guid,
        note_type_key=summary.note_type_key,
        deck_id=summary.deck_id,
        fields=dict(summary.fields),
        tags=tuple(sorted(summary.tags)),
        importance_tiers=summary.importance_tiers,
        note_importance=(
            summary.importance_tiers[0] if summary.importance_tiers else None
        ),
        retentions=summary.retentions,
        content_hash=summary.content_hash,
        revision=summary.revision,
        created_at=summary.created_at,
    )


@dataclass(slots=True)
class _TypeContext:
    note_type: NoteType
    first_field: str
    legacy_options: bool


class _ImportRun:
    """Mutable per-run caches shared by every row."""

    def __init__(
        self,
        content_service: ContentService,
        user_id: UserId,
        options: NoteImportOptions,
    ) -> None:
        self.content_service = content_service
        self.user_id = user_id
        self.options = options
        self.guid_entries = content_service.list_note_guid_index(user_id)
        self._guid_by_value = {
            entry.guid: entry for entry in self.guid_entries
        }
        self._types: dict[str, _TypeContext] = {}
        self._type_errors: dict[str, Exception] = {}
        self._indexes: dict[tuple[str, UUID | None], ImportCandidateIndex] = {}
        self._guid_indexes: dict[str, ImportCandidateIndex] = {}
        self.deck_labels: dict[UUID, str] = dict(
            content_service.deck_paths(user_id)
        )
        self.default_deck_label = self.deck_labels.get(options.deck_id)

    def type_context(self, key: str) -> _TypeContext:
        context = self._types.get(key)
        if context is not None:
            return context
        error = self._type_errors.get(key)
        if error is not None:
            # The lookup must stay outside the import transaction on SQLite;
            # replay the pre-resolved failure instead of opening a new session.
            raise error
        try:
            note_type = self.content_service.get_note_type_by_key(
                self.user_id, key
            )
        except NoteTypeNotFound as exc:
            self._type_errors[key] = exc
            raise
        if not note_type.fields:
            error = InvalidNote("the note type has no fields")
            self._type_errors[key] = error
            raise error
        context = _TypeContext(
            note_type=note_type,
            first_field=note_type.fields[0].name,
            legacy_options=(
                note_type.supports_options
                and choice_spec(note_type) is None
            ),
        )
        self._types[key] = context
        return context

    def index(
        self,
        context: _TypeContext,
        deck_id: UUID,
    ) -> ImportCandidateIndex:
        deck_scope: UUID | None = (
            deck_id if self.options.match_scope == "notetype_and_deck" else None
        )
        cache_key = (context.note_type.key, deck_scope)
        index = self._indexes.get(cache_key)
        if index is not None:
            return index
        deck_ids = None
        if deck_scope is not None:
            deck_ids = frozenset(
                self.content_service.deck_subtree_ids(
                    self.user_id, deck_scope
                )
            )
        candidates = self.content_service.list_import_candidates(
            self.user_id, context.note_type.key
        )
        index = ImportCandidateIndex(
            candidates,
            self.guid_entries,
            note_type_key=context.note_type.key,
            first_field=context.first_field,
            deck_ids=deck_ids,
        )
        self._indexes[cache_key] = index
        return index

    def index_cached(
        self,
        context: _TypeContext,
        deck_id: UUID,
    ) -> ImportCandidateIndex | None:
        """Return an index already built for this type/deck without querying."""
        deck_scope: UUID | None = (
            deck_id if self.options.match_scope == "notetype_and_deck" else None
        )
        return self._indexes.get((context.note_type.key, deck_scope))

    def guid_entry(self, guid: str) -> NoteGuidEntry | None:
        return self._guid_by_value.get(guid)

    def guid_index(self, context: _TypeContext) -> ImportCandidateIndex:
        """A GUID-first index for one type, independent of the row deck."""
        if self.options.match_scope == "notetype":
            return self.index(context, self.options.deck_id)
        key = context.note_type.key
        index = self._guid_indexes.get(key)
        if index is not None:
            return index
        candidates = self.content_service.list_import_candidates(
            self.user_id, key
        )
        index = ImportCandidateIndex(
            candidates,
            self.guid_entries,
            note_type_key=key,
            first_field=context.first_field,
            deck_ids=None,
        )
        self._guid_indexes[key] = index
        return index

    def empty_index(
        self,
        context: _TypeContext,
        deck_id: UUID,
    ) -> ImportCandidateIndex:
        """An index with no local candidates, used for a deck created mid-run.

        GUID matching still works because the global GUID entries are shared.
        """
        deck_scope: UUID | None = (
            deck_id if self.options.match_scope == "notetype_and_deck" else None
        )
        cache_key = (context.note_type.key, deck_scope)
        index = self._indexes.get(cache_key)
        if index is not None:
            return index
        index = ImportCandidateIndex(
            (),
            self.guid_entries,
            note_type_key=context.note_type.key,
            first_field=context.first_field,
            deck_ids=None,
        )
        self._indexes[cache_key] = index
        return index

    def deck_label(self, deck_id: UUID | None) -> str | None:
        if deck_id is None:
            return None
        return self.deck_labels.get(deck_id) or str(deck_id)


def _prepare_run(run: _ImportRun, items: list[IncomingNote]) -> None:
    """Resolve types and build candidate indexes before any write transaction.

    Every lookup opens its own transaction, so doing them lazily inside the
    import transaction would deadlock on SQLite's ``BEGIN IMMEDIATE``. Rows
    whose deck is created during the run get an empty index in the loop.
    """
    options = run.options
    for item in items:
        key = item.note_type_key or options.note_type_key
        try:
            context = run.type_context(key)
        except (NoteTypeNotFound, InvalidNote):
            # The row reports the missing or invalid type itself; one bad row
            # must not abort the whole run.
            continue
        if options.match_scope == "notetype":
            run.index(context, options.deck_id)
        elif item.deck_id is not None:
            run.index(context, item.deck_id)
        elif (
            item.deck_path is None
            and (options.deck_path is None or not options.deck_path.strip())
        ):
            run.index(context, options.deck_id)

    # A supplied GUID can match a note under a definition-compatible type.
    # Preload those contexts and GUID indexes before the write transaction so
    # the cross-type update never opens a second SQLite session.
    for entry in run.guid_entries:
        try:
            context = run.type_context(entry.note_type_key)
        except (NoteTypeNotFound, InvalidNote):
            continue
        run.guid_index(context)


def _resolve_deck(
    run: _ImportRun,
    item: IncomingNote,
    *,
    uow: ContentUnitOfWork | None,
) -> tuple[UUID, str | None]:
    options = run.options
    if item.deck_id is not None:
        label = item.deck_path or run.deck_label(item.deck_id)
        return item.deck_id, label
    path = item.deck_path if item.deck_path is not None else options.deck_path
    if path is None or not path.strip():
        return options.deck_id, run.deck_label(options.deck_id)
    resolved_path = path.strip()
    if options.create_missing_decks:
        if uow is not None:
            deck_id = run.content_service.ensure_deck_path_in_uow(
                uow, run.user_id, resolved_path
            )
        else:
            deck_id = run.content_service.ensure_deck_path(
                run.user_id, resolved_path
            )
        run.deck_labels[deck_id] = resolved_path
        return deck_id, resolved_path
    deck_id = run.content_service.resolve_deck_path(
        run.user_id, resolved_path
    )
    return deck_id, resolved_path


def import_notes(
    content_service: ContentService,
    user_id: UserId,
    options: NoteImportOptions,
    items: list[IncomingNote],
    *,
    skipped: int = 0,
    on_progress: Callable[[int, str | None], None] | None = None,
    should_cancel: Callable[[], bool] | None = None,
) -> ImportReport:
    options = replace(
        options, existing_notes=_normalize_existing_notes(options.existing_notes)
    )
    if options.existing_notes not in {"update", "ignore", "duplicate"}:
        raise InvalidImportRequest("invalid existing-notes mode")
    if options.match_scope not in {"notetype", "notetype_and_deck"}:
        raise InvalidImportRequest("invalid match scope")
    _validate_retention(options.default_retention)

    run = _ImportRun(content_service, user_id, options)
    # Validate the default note type eagerly so an invalid run fails before
    # touching storage.
    run.type_context(options.note_type_key)

    source_default = (options.source_default or "").strip() or None
    if source_default is not None and len(source_default) > 200:
        raise InvalidImportRequest("source must be at most 200 characters")
    if source_default is not None:
        default_type = run.type_context(options.note_type_key).note_type
        if "source" not in default_type.field_names:
            source_default = None
    if source_default != options.source_default:
        options = replace(options, source_default=source_default)
        run.options = options

    report = _ReportBuilder()
    report.total_rows = len(items)
    report.skipped = skipped
    tag_all = _normalize_tags(options.tag_all)
    tag_updated = _normalize_tags(options.tag_updated)

    _prepare_run(run, items)

    if options.single_transaction:
        _run_single_transaction(
            run,
            items,
            report=report,
            tag_all=tag_all,
            tag_updated=tag_updated,
            on_progress=on_progress,
            should_cancel=should_cancel,
        )
        return report.build()

    handled = 0
    cancelled = False
    for start in range(0, len(items), _IMPORT_CHUNK):
        chunk = items[start : start + _IMPORT_CHUNK]
        with content_service.unit_of_work() as uow:
            for item in chunk:
                if should_cancel is not None and should_cancel():
                    cancelled = True
                    break
                handled = _apply_item(
                    run,
                    uow,
                    item,
                    report=report,
                    tag_all=tag_all,
                    tag_updated=tag_updated,
                    on_progress=on_progress,
                    handled=handled,
                )
            uow.commit()
        if cancelled:
            report.cancelled = True
            break
    return report.build()


def _run_single_transaction(
    run: _ImportRun,
    items: list[IncomingNote],
    *,
    report: _ReportBuilder,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    on_progress: Callable[[int, str | None], None] | None,
    should_cancel: Callable[[], bool] | None,
) -> None:
    handled = 0
    cancelled = False
    uow = run.content_service.unit_of_work()
    try:
        with uow:
            for item in items:
                if should_cancel is not None and should_cancel():
                    cancelled = True
                    break
                handled = _apply_item(
                    run,
                    uow,
                    item,
                    report=report,
                    tag_all=tag_all,
                    tag_updated=tag_updated,
                    on_progress=on_progress,
                    handled=handled,
                )
            if cancelled:
                uow.rollback()
            else:
                uow.commit()
    except Exception:
        report.cancelled = False
        raise
    if cancelled:
        report.cancelled = True
        # Nothing committed: discard any per-row detail from this run.
        report.details.clear()
        report.added = 0
        report.updated = 0
        report.unchanged = 0
        report.ignored = 0
        report.skipped = 0
        report.cards_added = 0
        report.source_filled = 0
        report.source_replaced = 0
        report.source_kept = 0
        report.source_missing = 0
        report.importance_reset = 0


def _definitions_compatible(left: NoteType, right: NoteType) -> bool:
    """True when two note types share field names and template keys.

    A GUID can then update the existing note under its own type instead of
    failing as a cross-type conflict; the note type itself never changes.
    """
    return (
        tuple(left.field_names) == tuple(right.field_names)
        and tuple(template.key for template in left.templates)
        == tuple(template.key for template in right.templates)
    )


def _apply_item(
    run: _ImportRun,
    uow: ContentUnitOfWork,
    item: IncomingNote,
    *,
    report: _ReportBuilder,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    on_progress: Callable[[int, str | None], None] | None,
    handled: int,
) -> int:
    options = run.options
    row = item.row
    key = item.note_type_key or options.note_type_key
    note_type_name = key
    deck_label: str | None = None
    label: str | None = None
    try:
        context = run.type_context(key)
        note_type = context.note_type
        first_field = context.first_field
        deck_id, deck_label = _resolve_deck(run, item, uow=uow)
        label = (
            _progress_label(item.fields, first_field)
            if on_progress is not None
            else None
        )
        with uow.savepoint():
            guid = (item.guid or "").strip() or None
            if guid is not None and len(guid) > 64:
                report.error(
                    "invalid_guid",
                    "the GUID must be at most 64 characters",
                    row=row,
                    note_type=note_type_name,
                    deck=deck_label,
                )
                return handled + 1
            incoming = (
                dict(item.fields)
                if options.stored_choices
                else _normalize_incoming_choices(note_type, dict(item.fields))
            )
            index = run.index_cached(context, deck_id) or run.empty_index(
                context, deck_id
            )
            match = index.match(
                guid=guid,
                first_value=incoming.get(first_field, ""),
                duplicate=options.existing_notes == "duplicate",
            )
            if (
                match.error_code == "guid_conflict"
                and guid is not None
                and options.existing_notes != "duplicate"
            ):
                entry = run.guid_entry(guid)
                entry_context = None
                if entry is not None:
                    try:
                        entry_context = run.type_context(entry.note_type_key)
                    except (NoteTypeNotFound, InvalidNote):
                        entry_context = None
                if (
                    entry_context is not None
                    and _definitions_compatible(
                        note_type, entry_context.note_type
                    )
                ):
                    cross_index = run.guid_index(entry_context)
                    cross_match = cross_index.match(
                        guid=guid, first_value="", duplicate=False
                    )
                    if (
                        cross_match.candidate is not None
                        and cross_match.error_code is None
                        and not cross_match.skip
                    ):
                        # The GUID is authoritative. The existing note keeps
                        # its type; its definition is compatible with this row.
                        context = entry_context
                        note_type = context.note_type
                        first_field = context.first_field
                        note_type_name = note_type.key
                        incoming = (
                            dict(item.fields)
                            if options.stored_choices
                            else _normalize_incoming_choices(
                                note_type, dict(item.fields)
                            )
                        )
                        index = cross_index
                        match = cross_match
            if match.skip:
                report.ignored += 1
                report.detail(
                    ImportDetail(
                        row=row,
                        action="skipped",
                        guid=guid,
                        note_type=note_type_name,
                        deck=deck_label,
                        code="duplicate_guid",
                        message="the GUID already exists",
                    )
                )
                return handled + 1
            if match.error_code is not None:
                report.error(
                    match.error_code,
                    match.error_message or "the row could not be matched",
                    row=row,
                    note_type=note_type_name,
                    deck=deck_label,
                )
                return handled + 1
            if match.warning is not None:
                report.warning("ambiguous_match", match.warning, row=row)

            if match.candidate is None:
                _create_note(
                    run,
                    uow,
                    context,
                    item,
                    incoming,
                    deck_id=deck_id,
                    deck_label=deck_label,
                    guid=(
                        None
                        if match.fresh_guid
                        or options.existing_notes == "duplicate"
                        else guid
                    ),
                    tag_all=tag_all,
                    report=report,
                    index=index,
                )
            else:
                _update_note(
                    run,
                    uow,
                    context,
                    item,
                    incoming,
                    match.candidate,
                    deck_id=deck_id,
                    deck_label=deck_label,
                    tag_all=tag_all,
                    tag_updated=tag_updated,
                    report=report,
                    index=index,
                )
    except InvalidImportance:
        report.error(
            "invalid_importance",
            "importance must be a, b, c, or 1-3",
            row=row,
            note_type=note_type_name,
            deck=deck_label,
        )
    except NoteTypeNotFound as exc:
        report.error(
            "note_type_not_found",
            f"{exc}. Import the note type first, or use a deck archive, "
            "which carries note types.",
            row=row,
            note_type=note_type_name,
            deck=deck_label,
        )
    except InvalidNote as exc:
        report.error(
            "invalid_note", str(exc), row=row, note_type=note_type_name,
            deck=deck_label,
        )
    except Exception:  # noqa: BLE001 - row-level report
        logger.exception("import row failed for note type %s", note_type_name)
        report.error(
            "import_error",
            "the row could not be imported",
            row=row,
            note_type=note_type_name,
            deck=deck_label,
        )
    finally:
        handled += 1
        if on_progress is not None:
            on_progress(handled, label)
    return handled


def _create_note(
    run: _ImportRun,
    uow: ContentUnitOfWork,
    context: _TypeContext,
    item: IncomingNote,
    incoming: dict[str, str],
    *,
    deck_id: UUID,
    deck_label: str | None,
    guid: str | None,
    tag_all: tuple[str, ...],
    report: _ReportBuilder,
    index: ImportCandidateIndex,
) -> None:
    options = run.options
    note_type = context.note_type
    if context.legacy_options and item.options is None:
        report.error(
            "unsupported_mc_type",
            "this Multiple Choice note type needs its options; "
            "map the CSV option columns or use Library JSON with an options array",
            row=item.row,
            note_type=note_type.key,
            deck=deck_label,
        )
        return
    if not incoming.get(context.first_field, "").strip():
        report.error(
            "empty_identity",
            "the first field is required",
            row=item.row,
            field=context.first_field,
            note_type=note_type.key,
            deck=deck_label,
        )
        return
    importance = (
        item.importance
        if item.importance is not None
        else item.default_importance
    )
    retention = (
        item.retention
        if item.retention is not None
        else options.default_retention
    )
    _validate_importance(importance)
    _validate_retention(retention)
    incoming = dict(incoming)
    source_default = options.source_default
    has_source = "source" in note_type.field_names
    if source_default is not None:
        supplied_source = (incoming.get("source") or "").strip()
        if options.replace_existing_source or not supplied_source:
            if supplied_source != source_default:
                report.source_filled += 1
            incoming["source"] = source_default
        else:
            report.source_kept += 1
    elif has_source and not (incoming.get("source") or "").strip():
        report.source_missing += 1
    command = CreateNoteCommand(
        note_type_key=note_type.key,
        deck_id=deck_id,
        fields=incoming,
        options=item.options or (),
        tags=tuple(dict.fromkeys((*_normalize_tags(item.tags), *tag_all))),
        importance_tier=importance,
        retention_override=retention,
        strict_choices=False,
        guid=guid,
    )
    summary = run.content_service.create_note_with_summary_in_uow(
        uow, run.user_id, command
    )
    report.added += 1
    report.cards_added += summary.card_count
    report.detail(
        ImportDetail(
            row=item.row,
            action="new",
            note_id=summary.note_id,
            guid=summary.guid,
            note_type=note_type.key,
            deck=deck_label,
        )
    )
    index.add(_candidate_from_summary(summary))


def _update_note(
    run: _ImportRun,
    uow: ContentUnitOfWork,
    context: _TypeContext,
    item: IncomingNote,
    incoming: dict[str, str],
    candidate: NoteImportCandidate,
    *,
    deck_id: UUID,
    deck_label: str | None,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    report: _ReportBuilder,
    index: ImportCandidateIndex,
) -> None:
    options = run.options
    note_type = context.note_type
    first_field = context.first_field
    if options.existing_notes == "ignore":
        report.ignored += 1
        report.detail(
            ImportDetail(
                row=item.row,
                action="skipped",
                note_id=candidate.note_id,
                guid=candidate.guid,
                note_type=note_type.key,
                deck=deck_label,
                code="preserved",
                message="the note already exists",
            )
        )
        return

    if options.update_only_if_newer and (
        item.revision is None or item.revision <= candidate.revision
    ):
        report.unchanged += 1
        report.detail(
            ImportDetail(
                row=item.row,
                action="skipped",
                note_id=candidate.note_id,
                guid=candidate.guid,
                note_type=note_type.key,
                deck=deck_label,
                code="not_newer",
                message="the local note is not older than the archive copy",
            )
        )
        return

    merged = {**candidate.fields, **incoming}
    has_source = "source" in note_type.field_names
    source_default = options.source_default
    if source_default is not None:
        supplied_source = "source" in incoming
        existing_source = (candidate.fields.get("source") or "").strip()
        if options.replace_existing_source:
            if (merged.get("source") or "").strip() != source_default:
                merged["source"] = source_default
                report.source_replaced += 1
            else:
                report.source_kept += 1
        elif supplied_source or existing_source:
            report.source_kept += 1
        else:
            merged["source"] = source_default
            report.source_filled += 1
    elif has_source and not (merged.get("source") or "").strip():
        report.source_missing += 1
    merged = _complete_fields(note_type, merged)
    if not merged.get(first_field, "").strip():
        report.error(
            "empty_identity",
            "the first field is required",
            row=item.row,
            field=first_field,
            note_type=note_type.key,
            deck=deck_label,
        )
        return

    base_tags = set(candidate.tags)
    base_tags.update(_normalize_tags(item.tags))
    base_tags.update(tag_all)
    incoming_hash = note_content_hash(
        note_type.key,
        merged,
        tuple(base_tags),
    )
    content_changed = incoming_hash != candidate.content_hash

    incoming_importance = item.importance
    importance_changed = (
        incoming_importance is not None
        and candidate.note_importance != incoming_importance
    )
    incoming_retention = item.retention
    retention_changed = (
        incoming_retention is not None
        and (
            not candidate.retentions
            or set(candidate.retentions) != {incoming_retention}
        )
    )

    legacy_options_changed = False
    if (
        item.options is not None
        and choice_spec(note_type) is None
        and note_type.supports_options
    ):
        # Read through the active import UoW; get_note opens its own
        # transaction and would deadlock against the held write lock.
        current_options = uow.options.list_for_note(
            run.user_id, candidate.note_id
        )
        legacy_options_changed = [
            (option.text, option.is_correct) for option in current_options
        ] != [(option.text, option.is_correct) for option in item.options]

    if (
        item.revision is not None
        and item.revision < candidate.revision
        and (content_changed or legacy_options_changed)
    ):
        report.error(
            "stale_revision",
            "the note was revised after this copy was taken; re-export it",
            row=item.row,
            note_type=note_type.key,
            deck=deck_label,
        )
        return
    if item.revision is not None and item.revision > candidate.revision:
        report.warning(
            "revision_ahead",
            "the supplied revision is newer than the library; it was ignored",
            row=item.row,
        )

    changed = (
        content_changed
        or legacy_options_changed
        or importance_changed
        or retention_changed
    )
    if not changed:
        report.unchanged += 1
        report.detail(
            ImportDetail(
                row=item.row,
                action="skipped",
                note_id=candidate.note_id,
                guid=candidate.guid,
                note_type=note_type.key,
                deck=deck_label,
                code="unchanged",
                message="the note is unchanged",
            )
        )
        return
    base_tags.update(tag_updated)
    final_hash = note_content_hash(note_type.key, merged, tuple(base_tags))
    tags_changed = base_tags != set(candidate.tags)

    run.content_service.apply_note_update_in_uow(
        uow,
        run.user_id,
        candidate.note_id,
        UpdateNoteCommand(
            fields=merged,
            options=item.options,
            tags=tuple(sorted(base_tags)) if tags_changed else None,
            importance_tier=(
                incoming_importance if importance_changed else None
            ),
            change_importance=importance_changed,
            retention_override=(
                incoming_retention if retention_changed else None
            ),
            change_retention=retention_changed,
        ),
    )
    report.updated += 1
    report.detail(
        ImportDetail(
            row=item.row,
            action="updated",
            note_id=candidate.note_id,
            guid=candidate.guid,
            note_type=note_type.key,
            deck=deck_label,
        )
    )
    index.replace(
        replace(
            candidate,
            fields=merged,
            tags=tuple(sorted(base_tags)),
            importance_tiers=(
                tuple(incoming_importance for _ in candidate.importance_tiers)
                if importance_changed and incoming_importance is not None
                else candidate.importance_tiers
            ),
            note_importance=(
                incoming_importance
                if importance_changed and incoming_importance is not None
                else candidate.note_importance
            ),
            retentions=(
                tuple(incoming_retention for _ in candidate.retentions)
                if retention_changed
                else candidate.retentions
            ),
            content_hash=final_hash,
            revision=candidate.revision + (
                1 if final_hash != candidate.content_hash else 0
            ),
        )
    )
