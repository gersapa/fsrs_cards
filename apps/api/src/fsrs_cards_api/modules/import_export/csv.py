"""CSV/TSV import with explicit field mapping."""

from __future__ import annotations

import csv
import io
from collections.abc import Mapping
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteOptionInput,
)
from fsrs_cards_api.modules.content.service import ContentService

from .errors import InvalidCsvRequest


@dataclass(frozen=True, slots=True)
class CsvOptionColumn:
    header: str
    is_correct: bool


@dataclass(frozen=True, slots=True)
class CsvImportCommand:
    content: str
    note_type: str
    deck_id: UUID
    field_mapping: Mapping[str, str]
    delimiter: str = ","
    tags_column: str | None = None
    priority_column: str | None = None
    option_columns: tuple[CsvOptionColumn, ...] = ()


@dataclass(frozen=True, slots=True)
class CsvRowError:
    row: int
    message: str


@dataclass(frozen=True, slots=True)
class CsvImportReport:
    imported: int
    errors: tuple[CsvRowError, ...]


def import_csv(
    content_service: ContentService,
    user_id: UserId,
    command: CsvImportCommand,
) -> CsvImportReport:
    if len(command.delimiter) != 1:
        raise InvalidCsvRequest("delimiter must be a single character")
    if not command.field_mapping:
        raise InvalidCsvRequest("field mapping must not be empty")
    reader = csv.DictReader(
        io.StringIO(command.content),
        delimiter=command.delimiter,
    )
    if reader.fieldnames is None:
        raise InvalidCsvRequest("CSV content has no header row")
    headers = set(reader.fieldnames)
    missing = sorted(
        {
            *command.field_mapping.values(),
            *(
                [command.tags_column]
                if command.tags_column is not None
                else []
            ),
            *(
                [command.priority_column]
                if command.priority_column is not None
                else []
            ),
            *(option.header for option in command.option_columns),
        }
        - headers
    )
    if missing:
        raise InvalidCsvRequest(f"CSV is missing headers: {', '.join(missing)}")

    imported = 0
    errors: list[CsvRowError] = []
    for line_number, row in enumerate(reader, start=2):
        try:
            if None in row or any(
                row.get(header) is None for header in reader.fieldnames
            ):
                raise ValueError(
                    "CSV row column count does not match the header"
                )
            fields = {
                field: (row.get(header) or "")
                for field, header in command.field_mapping.items()
            }
            tags: tuple[str, ...] = ()
            if command.tags_column is not None:
                tags = tuple(
                    tag.strip()
                    for tag in (row.get(command.tags_column) or "").split(";")
                    if tag.strip()
                )
            priority = 3
            if command.priority_column is not None:
                raw_priority = (row.get(command.priority_column) or "").strip()
                if raw_priority:
                    priority = int(raw_priority)
            options: tuple[NoteOptionInput, ...] = ()
            if command.option_columns:
                options = tuple(
                    NoteOptionInput(
                        text=(row.get(column.header) or "").strip(),
                        is_correct=column.is_correct,
                    )
                    for column in command.option_columns
                )
            content_service.create_note(
                user_id,
                CreateNoteCommand(
                    note_type_key=command.note_type,
                    deck_id=command.deck_id,
                    fields=fields,
                    options=options,
                    tags=tags,
                    priority=priority,
                    strict_choices=True,
                ),
            )
            imported += 1
        except Exception as exc:  # noqa: BLE001 - row-level report
            errors.append(CsvRowError(row=line_number, message=str(exc)))
    return CsvImportReport(imported=imported, errors=tuple(errors))
