"""Read-only inspection of an import file (preview and format detection)."""

from __future__ import annotations

import json
from typing import Any

from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.content.service import ContentService

from .csv import inspect_csv
from .csv_parse import ParsedCsv
from .errors import ImportValidationError, LegacyJsonFormat
from .library_json import (
    FORMAT as LIBRARY_FORMAT,
)
from .library_json import (
    library_is_empty,
    parse_library_json,
    summarize_library_json,
)
from .notes_json import (
    FORMAT as NOTES_FORMAT,
)
from .notes_json import (
    parse_notes_json,
)
from .schemas import (
    CsvInspectOut,
    ImportInspectOut,
    InspectColumnOut,
    InspectNotePreviewOut,
    LibraryJsonInspectOut,
    NotesJsonInspectOut,
)


def _json_format(content: str) -> str | None:
    stripped = content.lstrip()
    if not stripped.startswith("{"):
        return None
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            f"the file is not valid JSON: {exc.msg} at line {exc.lineno}"
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the JSON root must be an object")
    fmt = payload.get("format")
    if fmt is None and payload.get("format_version") == 1:
        raise LegacyJsonFormat()
    return fmt


def _csv_columns(parsed: ParsedCsv) -> list[InspectColumnOut]:
    columns: list[InspectColumnOut] = []
    for index, label in enumerate(parsed.labels):
        values = [
            row.cells[index].strip()
            for row in parsed.rows
            if index < len(row.cells) and row.cells[index].strip()
        ]
        samples: list[str] = []
        for value in values:
            if value not in samples:
                samples.append(value[:80])
            if len(samples) >= 3:
                break
        columns.append(
            InspectColumnOut(
                index=index,
                label=label.strip(),
                non_empty=len(values),
                samples=samples,
            )
        )
    return columns


def _csv_inspect(parsed: ParsedCsv) -> CsvInspectOut:
    return CsvInspectOut(
        delimiter=parsed.delimiter,
        delimiter_guessed=parsed.delimiter_guessed,
        has_header=parsed.has_header,
        column_count=parsed.column_count,
        columns=_csv_columns(parsed),
        preview=[list(row) for row in parsed.preview()],
        data_row_count=parsed.data_row_count,
        blank_row_count=parsed.blank_count,
        warnings=list(parsed.warnings),
    )


def _notes_preview(document: Any) -> list[InspectNotePreviewOut]:
    preview: list[InspectNotePreviewOut] = []
    for note in document.notes[:5]:
        fields = note.get("fields")
        if isinstance(fields, dict):
            values = list(fields.values())
            first = str(values[0]) if values else ""
        elif isinstance(fields, list):
            first = str(fields[0]) if fields else ""
        else:
            first = ""
        preview.append(
            InspectNotePreviewOut(
                note_type=document.note_type_hint,
                deck=document.deck_hint,
                first_field=first[:200],
                tags=[
                    str(tag)
                    for tag in (
                        note.get("tags")
                        if isinstance(note.get("tags"), list)
                        else []
                    )
                ],
            )
        )
    return preview


def inspect_import(
    content_service: ContentService,
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    content: str,
    note_type_key: str | None,
    delimiter: str | None,
    has_header: bool | None,
) -> ImportInspectOut:
    fmt = _json_format(content)
    if fmt == NOTES_FORMAT:
        document = parse_notes_json(content)
        return NotesJsonInspectOut(
            format_version=1,
            field_form=document.field_form,
            declared_fields=list(document.declared_fields),
            note_count=len(document.notes),
            notes_preview=_notes_preview(document),
            note_type_hint=document.note_type_hint,
            deck_hint=document.deck_hint,
        )
    if fmt == LIBRARY_FORMAT:
        payload = parse_library_json(content)
        summary = summarize_library_json(payload)
        with session_factory() as session:
            can_restore = library_is_empty(session, user_id)
        return LibraryJsonInspectOut(
            can_restore=can_restore,
            notes_preview=[
                InspectNotePreviewOut(
                    note_type=item.get("note_type"),
                    deck=item.get("deck"),
                    first_field=item.get("first_field", ""),
                    tags=list(item.get("tags") or []),
                )
                for item in summary.pop("notes_preview")
            ],
            **summary,
        )
    if fmt is not None:
        raise ImportValidationError(
            f"unsupported JSON format {fmt!r}; expected {NOTES_FORMAT!r} or "
            f"{LIBRARY_FORMAT!r}"
        )
    parsed = inspect_csv(
        content,
        content_service,
        user_id,
        note_type_key,
        delimiter=delimiter,
        has_header=has_header,
    )
    return _csv_inspect(parsed)
