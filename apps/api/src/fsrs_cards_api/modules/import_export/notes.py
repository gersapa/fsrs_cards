"""The shared note import engine.

CSV rows, Library JSON notes, and archive records all become ``IncomingNote``
values and run through the same matching, merge, and report rules.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import InvalidNote, InvalidPriority
from fsrs_cards_api.modules.content.hashing import canonical_tag, note_content_hash
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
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

# Rows applied per transaction. Each row keeps its own savepoint, so one bad
# row rolls back alone; the chunk reuses the note-type catalogue and commits
# once, and the browser projection rebuilds all dirty notes together.
_IMPORT_CHUNK = 200

MAX_ERRORS = 100
MIN_RETENTION = 0.80
MAX_RETENTION = 0.97


@dataclass(frozen=True, slots=True)
class ImportIssue:
    code: str
    message: str
    row: int | None = None
    column: int | None = None
    field: str | None = None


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
    cancelled: bool = False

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
            cancelled=self.cancelled or other.cancelled,
        )


@dataclass(frozen=True, slots=True)
class IncomingNote:
    fields: dict[str, str]
    guid: str | None = None
    tags: tuple[str, ...] = ()
    priority: int | None = None
    retention: float | None = None
    options: tuple[NoteOptionInput, ...] | None = None
    revision: int | None = None
    content_hash: str | None = None
    row: int | None = None


@dataclass(frozen=True, slots=True)
class NoteImportOptions:
    note_type_key: str
    deck_id: UUID
    existing_notes: str = "update"
    match_scope: str = "notetype"
    tag_all: tuple[str, ...] = ()
    tag_updated: tuple[str, ...] = ()
    default_priority: int = 3
    default_retention: float | None = None
    source_default: str | None = None
    replace_existing_source: bool = False
    # Library JSON and `.fsz` carry stored (already normalized) choice text;
    # CSV and `.fszc` carry authoring prefixes that must be checked.
    stored_choices: bool = False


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
    cancelled: bool = False

    def error(
        self,
        code: str,
        message: str,
        *,
        row: int | None = None,
        column: int | None = None,
        field: str | None = None,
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
            cancelled=self.cancelled,
        )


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


def _validate_priority(value: int | None) -> None:
    if value is not None and not 1 <= value <= 5:
        raise InvalidPriority(value)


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
        priorities=summary.priorities,
        retentions=summary.retentions,
        content_hash=summary.content_hash,
        revision=summary.revision,
        created_at=summary.created_at,
    )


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
    if options.existing_notes not in {"update", "ignore", "duplicate"}:
        raise InvalidImportRequest("invalid existing-notes mode")
    if options.match_scope not in {"notetype", "notetype_and_deck"}:
        raise InvalidImportRequest("invalid match scope")
    _validate_priority(options.default_priority)
    _validate_retention(options.default_retention)

    note_type = content_service.get_note_type_by_key(
        user_id, options.note_type_key
    )
    if not note_type.fields:
        raise InvalidNote("the note type has no fields")
    first_field = note_type.fields[0].name
    legacy_options = note_type.supports_options and choice_spec(note_type) is None
    source_default = (options.source_default or "").strip() or None
    if source_default is not None and len(source_default) > 200:
        raise InvalidImportRequest("source must be at most 200 characters")
    if source_default is not None and "source" not in note_type.field_names:
        source_default = None
    if source_default != options.source_default:
        options = replace(options, source_default=source_default)

    deck_ids = None
    if options.match_scope == "notetype_and_deck":
        deck_ids = frozenset(
            content_service.deck_subtree_ids(user_id, options.deck_id)
        )
    candidates = content_service.list_import_candidates(
        user_id, options.note_type_key
    )
    index = ImportCandidateIndex(
        candidates,
        content_service.list_note_guid_index(user_id),
        note_type_key=note_type.key,
        first_field=first_field,
        deck_ids=deck_ids,
    )

    report = _ReportBuilder()
    report.total_rows = len(items)
    report.skipped = skipped
    tag_all = _normalize_tags(options.tag_all)
    tag_updated = _normalize_tags(options.tag_updated)

    handled = 0
    cancelled = False
    for start in range(0, len(items), _IMPORT_CHUNK):
        chunk = items[start : start + _IMPORT_CHUNK]
        with content_service.unit_of_work() as uow:
            for item in chunk:
                if should_cancel is not None and should_cancel():
                    cancelled = True
                    break
                row = item.row
                label = (
                    _progress_label(item.fields, first_field)
                    if on_progress is not None
                    else None
                )
                try:
                    with uow.savepoint():
                        guid = (item.guid or "").strip() or None
                        if guid is not None and len(guid) > 64:
                            report.error(
                                "invalid_guid",
                                "the GUID must be at most 64 characters",
                                row=row,
                            )
                            continue
                        incoming = (
                            dict(item.fields)
                            if options.stored_choices
                            else _normalize_incoming_choices(
                                note_type, dict(item.fields)
                            )
                        )
                        match = index.match(
                            guid=guid,
                            first_value=incoming.get(first_field, ""),
                            duplicate=options.existing_notes == "duplicate",
                        )
                        if match.error_code is not None:
                            report.error(
                                match.error_code,
                                match.error_message or "the row could not be matched",
                                row=row,
                            )
                            continue
                        if match.warning is not None:
                            report.warning("ambiguous_match", match.warning, row=row)

                        if match.candidate is None:
                            _create_note(
                                content_service,
                                user_id,
                                note_type,
                                options,
                                item,
                                incoming,
                                guid=(
                                    None
                                    if match.fresh_guid
                                    or options.existing_notes == "duplicate"
                                    else guid
                                ),
                                tag_all=tag_all,
                                report=report,
                                index=index,
                                first_field=first_field,
                                legacy_options=legacy_options,
                                uow=uow,
                            )
                        else:
                            _update_note(
                                content_service,
                                user_id,
                                note_type,
                                options,
                                item,
                                incoming,
                                match.candidate,
                                tag_all=tag_all,
                                tag_updated=tag_updated,
                                report=report,
                                index=index,
                                first_field=first_field,
                                uow=uow,
                            )
                except InvalidPriority:
                    report.error(
                        "invalid_priority",
                        "priority must be between 1 and 5",
                        row=row,
                    )
                except InvalidNote as exc:
                    report.error("invalid_note", str(exc), row=row)
                except Exception as exc:  # noqa: BLE001 - row-level report
                    report.error("import_error", str(exc), row=row)
                finally:
                    handled += 1
                    if on_progress is not None:
                        on_progress(handled, label)
            uow.commit()
        if cancelled:
            report.cancelled = True
            break
    return report.build()


def _create_note(
    content_service: ContentService,
    user_id: UserId,
    note_type: NoteType,
    options: NoteImportOptions,
    item: IncomingNote,
    incoming: dict[str, str],
    *,
    guid: str | None,
    tag_all: tuple[str, ...],
    report: _ReportBuilder,
    index: ImportCandidateIndex,
    first_field: str,
    legacy_options: bool,
    uow: ContentUnitOfWork,
) -> None:
    if legacy_options and item.options is None:
        report.error(
            "unsupported_mc_type",
            "this Multiple Choice note type needs its options; "
            "map the CSV option columns or use Library JSON with an options array",
            row=item.row,
        )
        return
    if not incoming.get(first_field, "").strip():
        report.error(
            "empty_identity",
            "the first field is required",
            row=item.row,
            field=first_field,
        )
        return
    priority = (
        item.priority
        if item.priority is not None
        else options.default_priority
    )
    retention = (
        item.retention
        if item.retention is not None
        else options.default_retention
    )
    _validate_priority(priority)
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
        deck_id=options.deck_id,
        fields=incoming,
        options=item.options or (),
        tags=tuple(dict.fromkeys((*_normalize_tags(item.tags), *tag_all))),
        priority=priority,
        retention_override=retention,
        strict_choices=False,
        guid=guid,
    )
    summary = content_service.create_note_with_summary_in_uow(
        uow, user_id, command
    )
    report.added += 1
    report.cards_added += summary.card_count
    index.add(_candidate_from_summary(summary))


def _update_note(
    content_service: ContentService,
    user_id: UserId,
    note_type: NoteType,
    options: NoteImportOptions,
    item: IncomingNote,
    incoming: dict[str, str],
    candidate: NoteImportCandidate,
    *,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    report: _ReportBuilder,
    index: ImportCandidateIndex,
    first_field: str,
    uow: ContentUnitOfWork,
) -> None:
    if options.existing_notes == "ignore":
        report.ignored += 1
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

    incoming_priority = item.priority
    priority_changed = (
        incoming_priority is not None
        and (
            not candidate.priorities
            or set(candidate.priorities) != {incoming_priority}
        )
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
        current = content_service.get_note(user_id, candidate.note_id)
        legacy_options_changed = [
            (option.text, option.is_correct) for option in current.options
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
        or priority_changed
        or retention_changed
    )
    if not changed:
        report.unchanged += 1
        return
    base_tags.update(tag_updated)
    final_hash = note_content_hash(note_type.key, merged, tuple(base_tags))
    tags_changed = base_tags != set(candidate.tags)

    content_service.apply_note_update_in_uow(
        uow,
        user_id,
        candidate.note_id,
        UpdateNoteCommand(
            fields=merged,
            options=item.options,
            tags=tuple(sorted(base_tags)) if tags_changed else None,
            priority=incoming_priority if priority_changed else None,
            retention_override=(
                incoming_retention if retention_changed else None
            ),
            change_retention=retention_changed,
        ),
    )
    report.updated += 1
    index.replace(
        replace(
            candidate,
            fields=merged,
            tags=tuple(sorted(base_tags)),
            priorities=(
                tuple(int(incoming_priority) for _ in candidate.priorities)
                if priority_changed and incoming_priority is not None
                else candidate.priorities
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

