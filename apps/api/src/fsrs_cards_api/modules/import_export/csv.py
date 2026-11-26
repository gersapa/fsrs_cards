"""CSV/TSV import built on the shared note engine.

Columns are positional. Header text is only a label in the UI; every mapping is
a 0-based column index (``None`` means not mapped). One shared mapping applies
to every note type in the file: regular column N becomes field N of the row's
resolved note type. Special columns are excluded from positional numbering.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import (
    InvalidNoteType,
    NoteTypeNotFound,
)
from fsrs_cards_api.modules.content.importance import (
    TIER_TO_INT,
    validate_tier,
)
from fsrs_cards_api.modules.content.models import (
    NoteOptionInput,
    NoteType,
)
from fsrs_cards_api.modules.content.service import ContentService

from .csv_parse import ParsedCsv, parse_csv
from .errors import InvalidCsvRequest
from .notes import (
    ImportDetail,
    ImportIssue,
    ImportReport,
    IncomingNote,
    NoteImportOptions,
    import_notes,
)
from .tag_list import parse_tag_list


@dataclass(frozen=True, slots=True)
class CsvOptionColumn:
    column: int
    is_correct: bool = False


@dataclass(frozen=True, slots=True)
class CsvImportCommand:
    content: str
    note_type: str
    deck_id: UUID
    field_columns: tuple[int | None, ...]
    deck_path: str | None = None
    create_missing_decks: bool = True
    delimiter: str | None = None
    has_header: bool | None = None
    first_row_header: bool | None = None
    guid_column: int | None = None
    tags_column: int | None = None
    importance_column: int | None = None
    retention_column: int | None = None
    notetype_column: int | None = None
    deck_column: int | None = None
    html: bool | None = None
    option_columns: tuple[CsvOptionColumn, ...] = ()
    existing_notes: str = "update"
    match_scope: str = "notetype"
    tag_all: tuple[str, ...] = ()
    tag_updated: tuple[str, ...] = ()
    # Tier (1-3) applied when no importance column is mapped; a mapped but
    # blank cell means inherit instead.
    default_importance: int = 3
    default_retention: float | None = None
    single_transaction: bool = True

    def resolved_has_header(self) -> bool | None:
        if self.first_row_header is not None:
            return self.first_row_header
        return self.has_header


def _cell(row: tuple[str, ...], column: int | None) -> str:
    if column is None or column < 0 or column >= len(row):
        return ""
    return row[column]


def _parse_importance(
    raw: str,
    label_to_tier: dict[str, int],
) -> int | None:
    """Resolve a tier letter, the configured label, or an integer 1-3.

    A blank cell means inherit, so it returns ``None``.
    """
    value = raw.strip()
    if not value:
        return None
    key = value.casefold()
    if key in TIER_TO_INT:
        return TIER_TO_INT[key]
    configured = label_to_tier.get(key)
    if configured is not None:
        return configured
    try:
        number = int(value)
    except ValueError as exc:
        raise ValueError(
            "importance must be a, b, c, the configured label, or 1-3"
        ) from exc
    return validate_tier(number)


def _parse_retention(raw: str) -> float | None:
    value = raw.strip()
    if not value:
        return None
    if value.endswith("%"):
        return float(value[:-1].strip()) / 100
    number = float(value)
    return number / 100 if number > 1 else number


def _resolve_column(
    value: int | None,
    *,
    name: str,
    column_count: int,
) -> int | None:
    if value is None:
        return None
    if not 0 <= value < column_count:
        raise InvalidCsvRequest(
            f"{name} column {value} is outside the file's {column_count} columns"
        )
    return value


_SPECIAL_NAMES = {
    "GUID": "guid_column",
    "tags": "tags_column",
    "importance": "importance_column",
    "retention": "retention_column",
    "note type": "notetype_column",
    "deck": "deck_column",
}


_GENERATED_KEY = re.compile(r"^(?P<base>.+)_(?:import)?[0-9a-f]{8,}$")


def _normalized_type_name(value: str) -> str:
    return re.sub(
        r"\s+",
        " ",
        value.replace("_", " ").replace("-", " "),
    ).strip().lower()


def _generated_key_base(value: str) -> str | None:
    match = _GENERATED_KEY.fullmatch(value)
    return match.group("base") if match else None


def _resolve_note_type(
    content_service: ContentService,
    user_id: UserId,
    value: str,
) -> NoteType:
    """Resolve a mixed-table note-type cell by key, name, or imported copy."""
    try:
        return content_service.get_note_type_by_key(user_id, value)
    except NoteTypeNotFound:
        note_types = list(content_service.list_note_types(user_id))
        matches = [
            note_type for note_type in note_types if note_type.name == value
        ]
        if not matches:
            # A prior import may have created "Name (imported)" from the same
            # definition. Reuse it rather than failing or creating a duplicate.
            matches = [
                note_type
                for note_type in note_types
                if note_type.name.startswith(f"{value} (imported")
            ]
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            raise InvalidCsvRequest(
                f"Note type name is ambiguous: {value!r}; use the note type key."
            ) from None
        base = _generated_key_base(value)
        if base is not None:
            try:
                return content_service.get_note_type_by_key(user_id, base)
            except NoteTypeNotFound:
                base_name = _normalized_type_name(base)
                matches = [
                    note_type
                    for note_type in note_types
                    if _normalized_type_name(note_type.name) == base_name
                    or _normalized_type_name(note_type.name).startswith(
                        f"{base_name} (imported"
                    )
                ]
                if len(matches) == 1:
                    return matches[0]
                if len(matches) > 1:
                    raise InvalidCsvRequest(
                        "Note type key is ambiguous: "
                        f"{value!r}; import the note type or use a deck archive."
                    ) from None
        raise


def _validate_mapping(
    command: CsvImportCommand,
    column_count: int,
) -> tuple[int | None, ...]:
    if not command.field_columns or command.field_columns[0] is None:
        raise InvalidCsvRequest("the first note-type field must be mapped")

    used: dict[int, str] = {}
    resolved: list[int | None] = []
    for index, value in enumerate(command.field_columns):
        column = _resolve_column(
            value,
            name=f"field {index + 1}",
            column_count=column_count,
        )
        resolved.append(column)
        if column is not None:
            if column in used:
                raise InvalidCsvRequest(
                    f"column {column} is mapped to both {used[column]} and "
                    f"field {index + 1}"
                )
            used[column] = f"field {index + 1}"

    special: dict[str, int | None] = {
        "GUID": command.guid_column,
        "tags": command.tags_column,
        "importance": command.importance_column,
        "retention": command.retention_column,
        "note type": command.notetype_column,
        "deck": command.deck_column,
        **{
            f"option {index + 1}": option.column
            for index, option in enumerate(command.option_columns)
        },
    }
    for name, value in special.items():
        column = _resolve_column(
            value,
            name=name,
            column_count=column_count,
        )
        if column is None:
            continue
        if column in used:
            raise InvalidCsvRequest(
                f"column {column} is mapped to both {used[column]} and {name}"
            )
        used[column] = name
    return tuple(resolved)


def inspect_csv(
    content: str,
    content_service: ContentService,
    user_id: UserId,
    note_type_key: str | None,
    *,
    delimiter: str | None = None,
    has_header: bool | None = None,
) -> ParsedCsv:
    field_names: tuple[str, ...] = ()
    if note_type_key:
        note_type = content_service.get_note_type_by_key(
            user_id, note_type_key
        )
        field_names = note_type.field_names
    return parse_csv(
        content,
        delimiter=delimiter,
        has_header=has_header,
        field_names=field_names,
    )


def import_csv(
    content_service: ContentService,
    user_id: UserId,
    command: CsvImportCommand,
    *,
    on_progress: Callable[[int, str | None], None] | None = None,
    should_cancel: Callable[[], bool] | None = None,
) -> ImportReport:
    default_type = content_service.get_note_type_by_key(
        user_id, command.note_type
    )
    parsed = parse_csv(
        command.content,
        delimiter=command.delimiter,
        has_header=command.resolved_has_header(),
        field_names=default_type.field_names,
    )
    columns = _validate_mapping(command, parsed.column_count)
    label_to_tier = {
        label.label.casefold(): label.tier
        for label in content_service.get_importance_labels(user_id)
    }

    base_errors: list[ImportIssue] = []
    items: list[IncomingNote] = []
    resolved_note_types: dict[str, NoteType] = {}
    missing_note_types: set[str] = set()
    for row in parsed.rows:
        if row.error is not None:
            base_errors.append(
                ImportIssue(
                    code="too_many_columns",
                    message=row.error,
                    row=row.record_number,
                )
            )
            continue
        try:
            note_type_key = (
                _cell(row.cells, command.notetype_column).strip()
                or command.note_type
            )
            note_type = resolved_note_types.get(note_type_key)
            if note_type is None and note_type_key not in missing_note_types:
                try:
                    note_type = _resolve_note_type(
                        content_service, user_id, note_type_key
                    )
                except NoteTypeNotFound:
                    missing_note_types.add(note_type_key)
                    note_type = None
                if note_type is not None:
                    resolved_note_types[note_type_key] = note_type
                    resolved_note_types[note_type.key] = note_type
                    resolved_note_types[note_type.name] = note_type
            if note_type is None:
                # The shared engine reports the row-level failure with the
                # note-type value, so the rest of the file still imports.
                items.append(
                    IncomingNote(
                        fields={},
                        row=row.record_number,
                        note_type_key=note_type_key,
                        deck_path=command.deck_path,
                    )
                )
                continue
            fields = {
                field.name: (
                    row.cells[column]
                    if column is not None and column < len(row.cells)
                    else ""
                )
                for field, column in zip(
                    note_type.fields, columns, strict=False
                )
                if column is not None
            }
            guid = _cell(row.cells, command.guid_column).strip() or None
            if guid is not None and len(guid) > 64:
                raise ValueError("the GUID must be at most 64 characters")
            tags = parse_tag_list(_cell(row.cells, command.tags_column))
            if command.importance_column is None:
                importance = None
                default_importance = command.default_importance
            else:
                importance = _parse_importance(
                    _cell(row.cells, command.importance_column),
                    label_to_tier,
                )
                default_importance = None
            retention = _parse_retention(
                _cell(row.cells, command.retention_column)
            )
            deck_path = _cell(row.cells, command.deck_column).strip() or (
                command.deck_path
            )
            # A path is resolved (and created when allowed) by the shared
            # engine inside the import transaction; otherwise the fixed deck
            # id applies.
            deck_id = None if deck_path else command.deck_id
            options = (
                tuple(
                    NoteOptionInput(
                        text=_cell(row.cells, option.column).strip(),
                        is_correct=option.is_correct,
                    )
                    for option in command.option_columns
                )
                if command.option_columns
                else None
            )
            items.append(
                IncomingNote(
                    fields=fields,
                    guid=guid,
                    tags=tags,
                    importance=importance,
                    default_importance=default_importance,
                    retention=retention,
                    options=options,
                    row=row.record_number,
                    note_type_key=note_type.key,
                    deck_id=deck_id,
                    deck_path=deck_path,
                )
            )
        except InvalidNoteType:
            base_errors.append(
                ImportIssue(
                    code="unknown_note_type",
                    message=(
                        f"unknown note type {note_type_key!r}"
                    ),
                    row=row.record_number,
                )
            )
        except (TypeError, ValueError) as exc:
            base_errors.append(
                ImportIssue(
                    code="invalid_row",
                    message=str(exc),
                    row=row.record_number,
                )
            )

    report = import_notes(
        content_service,
        user_id,
        NoteImportOptions(
            note_type_key=command.note_type,
            deck_id=command.deck_id,
            existing_notes=command.existing_notes,
            match_scope=command.match_scope,
            tag_all=command.tag_all,
            tag_updated=command.tag_updated,
            default_retention=command.default_retention,
            deck_path=command.deck_path,
            create_missing_decks=command.create_missing_decks,
            single_transaction=command.single_transaction,
        ),
        items,
        skipped=parsed.blank_count,
        on_progress=on_progress,
        should_cancel=should_cancel,
    )
    if base_errors:
        base_details = tuple(
            ImportDetail(
                row=error.row,
                action="failed",
                code=error.code,
                message=error.message,
            )
            for error in base_errors
        )
        report = ImportReport(
            added=report.added,
            updated=report.updated,
            unchanged=report.unchanged,
            ignored=report.ignored,
            skipped=report.skipped,
            total_rows=report.total_rows + len(base_errors),
            cards_added=report.cards_added,
            errors=(*base_errors, *report.errors),
            warnings=report.warnings,
            errors_total=report.errors_total + len(base_errors),
            cancelled=report.cancelled,
            details=(*base_details, *report.details),
        )
    return report
