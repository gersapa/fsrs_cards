"""CSV/TSV import built on the shared note engine.

Columns are positional. Header text is only a label in the UI; every mapping is
a 0-based column index (``None`` means not mapped).
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import NoteOptionInput
from fsrs_cards_api.modules.content.service import ContentService

from .csv_parse import ParsedCsv, parse_csv
from .errors import InvalidCsvRequest
from .notes import (
    ImportIssue,
    ImportReport,
    IncomingNote,
    NoteImportOptions,
    import_notes,
)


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
    guid_column: int | None = None
    tags_column: int | None = None
    priority_column: int | None = None
    retention_column: int | None = None
    option_columns: tuple[CsvOptionColumn, ...] = ()
    existing_notes: str = "update"
    match_scope: str = "notetype"
    tag_all: tuple[str, ...] = ()
    tag_updated: tuple[str, ...] = ()
    default_priority: int = 3
    default_retention: float | None = None


def _cell(row: tuple[str, ...], column: int | None) -> str:
    if column is None or column < 0 or column >= len(row):
        return ""
    return row[column]


def _parse_priority(raw: str) -> int | None:
    value = raw.strip()
    if not value:
        return None
    return int(value)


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


def _validate_mapping(
    command: CsvImportCommand,
    field_count: int,
    column_count: int,
) -> tuple[int | None, ...]:
    if len(command.field_columns) != field_count:
        raise InvalidCsvRequest(
            f"the note type has {field_count} fields but the mapping has "
            f"{len(command.field_columns)} entries"
        )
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

    metadata = {
        "GUID": command.guid_column,
        "tags": command.tags_column,
        "priority": command.priority_column,
        "retention": command.retention_column,
        **{
            f"option {index + 1}": option.column
            for index, option in enumerate(command.option_columns)
        },
    }
    for name, value in metadata.items():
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


def _resolve_deck(
    content_service: ContentService,
    user_id: UserId,
    deck_id: UUID,
    deck_path: str | None,
    *,
    create_missing: bool,
) -> UUID:
    if not deck_path or not deck_path.strip():
        return deck_id
    path = deck_path.strip()
    if create_missing:
        return content_service.ensure_deck_path(user_id, path)
    paths = content_service.deck_paths(user_id)
    matches = [candidate for candidate, value in paths.items() if value == path]
    if not matches:
        raise InvalidCsvRequest(f"Unknown deck {path!r}.")
    if len(matches) > 1:
        raise InvalidCsvRequest(f"Deck path {path!r} is ambiguous.")
    return matches[0]


def import_csv(
    content_service: ContentService,
    user_id: UserId,
    command: CsvImportCommand,
) -> ImportReport:
    note_type = content_service.get_note_type_by_key(
        user_id, command.note_type
    )
    parsed = parse_csv(
        command.content,
        delimiter=command.delimiter,
        has_header=command.has_header,
        field_names=note_type.field_names,
    )
    columns = _validate_mapping(
        command,
        len(note_type.fields),
        parsed.column_count,
    )

    base_errors: list[ImportIssue] = []
    items: list[IncomingNote] = []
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
            fields = {
                field.name: (row.cells[column] if column is not None else "")
                for field, column in zip(note_type.fields, columns, strict=True)
                if column is not None
            }
            guid = _cell(row.cells, command.guid_column).strip() or None
            if guid is not None and len(guid) > 64:
                raise ValueError("the GUID must be at most 64 characters")
            tags = tuple(
                tag.strip()
                for tag in _cell(row.cells, command.tags_column).split(";")
                if tag.strip()
            )
            priority = _parse_priority(
                _cell(row.cells, command.priority_column)
            )
            retention = _parse_retention(
                _cell(row.cells, command.retention_column)
            )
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
                    priority=priority,
                    retention=retention,
                    options=options,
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
            deck_id=_resolve_deck(
                content_service,
                user_id,
                command.deck_id,
                command.deck_path,
                create_missing=command.create_missing_decks,
            ),
            existing_notes=command.existing_notes,
            match_scope=command.match_scope,
            tag_all=command.tag_all,
            tag_updated=command.tag_updated,
            default_priority=command.default_priority,
            default_retention=command.default_retention,
        ),
        items,
        skipped=parsed.blank_count,
    )
    if base_errors:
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
        )
    return report
