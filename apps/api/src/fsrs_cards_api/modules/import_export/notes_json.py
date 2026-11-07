"""The simple, note-centric JSON import format (``fsrs-cards-notes``)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import NoteOptionInput, NoteType
from fsrs_cards_api.modules.content.service import ContentService

from .errors import ImportValidationError
from .notes import ImportIssue, ImportReport, IncomingNote, NoteImportOptions, import_notes

FORMAT = "fsrs-cards-notes"
FORMAT_VERSION = 1


@dataclass(frozen=True, slots=True)
class NotesJsonDocument:
    note_type_hint: str | None
    deck_hint: str | None
    field_form: Literal["object", "array"]
    declared_fields: tuple[str, ...]
    notes: tuple[dict[str, Any], ...]


def _decode(content: str) -> dict[str, Any]:
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            f"the file is not valid JSON: {exc.msg} at line {exc.lineno}"
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the JSON root must be an object")
    return payload


def parse_notes_json(content: str) -> NotesJsonDocument:
    payload = _decode(content)
    if payload.get("format") != FORMAT:
        raise ImportValidationError(
            f"expected format {FORMAT!r}; this is not a Notes JSON file"
        )
    version = payload.get("format_version")
    if version != FORMAT_VERSION:
        raise ImportValidationError(
            f"unsupported Notes JSON format version: {version!r}"
        )
    raw_notes = payload.get("notes")
    if not isinstance(raw_notes, list) or not raw_notes:
        raise ImportValidationError("'notes' must be a non-empty array")

    note_type_hint = payload.get("note_type")
    if note_type_hint is not None and not isinstance(note_type_hint, str):
        raise ImportValidationError("'note_type' must be a string")
    deck_hint = payload.get("deck")
    if deck_hint is not None and not isinstance(deck_hint, str):
        raise ImportValidationError("'deck' must be a string")

    form: Literal["object", "array"] | None = None
    declared: list[str] = []
    for index, note in enumerate(raw_notes, start=1):
        if not isinstance(note, dict):
            raise ImportValidationError(f"note {index} must be an object")
        fields = note.get("fields")
        if isinstance(fields, dict):
            current: Literal["object", "array"] = "object"
            declared.extend(str(name) for name in fields)
        elif isinstance(fields, list):
            current = "array"
        else:
            raise ImportValidationError(
                f"note {index}: 'fields' must be an object or an array"
            )
        if form is None:
            form = current
        elif form != current:
            raise ImportValidationError(
                "all notes must use the same field form (object or array)"
            )

    return NotesJsonDocument(
        note_type_hint=note_type_hint,
        deck_hint=deck_hint,
        field_form=form or "object",
        declared_fields=tuple(dict.fromkeys(declared)),
        notes=tuple(raw_notes),
    )


def _text(value: Any, *, where: str) -> str:
    if value is None:
        return ""
    if isinstance(value, (str, int, float, bool)):
        return str(value)
    raise ImportValidationError(f"{where} must be text")


def _fields_for(
    note: dict[str, Any],
    note_type: NoteType,
    *,
    row: int,
) -> dict[str, str]:
    raw = note.get("fields")
    if isinstance(raw, dict):
        return {
            str(name): _text(value, where=f"note {row} field {name!r}")
            for name, value in raw.items()
        }
    if isinstance(raw, list):
        if len(raw) > len(note_type.fields):
            raise ImportValidationError(
                f"note {row} has {len(raw)} values but the note type has "
                f"{len(note_type.fields)} fields"
            )
        return {
            field.name: _text(value, where=f"note {row} value {index + 1}")
            for index, (field, value) in enumerate(
                zip(note_type.fields, raw, strict=False)
            )
        }
    raise ImportValidationError(
        f"note {row}: 'fields' must be an object or an array"
    )


def _tags_for(note: dict[str, Any], *, row: int) -> tuple[str, ...]:
    raw = note.get("tags")
    if raw is None:
        return ()
    if isinstance(raw, str):
        return tuple(tag.strip() for tag in raw.split(";") if tag.strip())
    if isinstance(raw, list):
        return tuple(
            _text(tag, where=f"note {row} tag").strip()
            for tag in raw
            if _text(tag, where=f"note {row} tag").strip()
        )
    raise ImportValidationError(f"note {row}: 'tags' must be an array or a string")


def _priority_for(note: dict[str, Any], *, row: int) -> int | None:
    raw = note.get("priority")
    if raw is None:
        return None
    if not isinstance(raw, int) or isinstance(raw, bool):
        raise ImportValidationError(f"note {row}: 'priority' must be an integer")
    return raw


def _retention_for(note: dict[str, Any], *, row: int) -> float | None:
    raw = note.get("retention")
    if raw is None:
        return None
    if not isinstance(raw, (int, float)) or isinstance(raw, bool):
        raise ImportValidationError(f"note {row}: 'retention' must be a number")
    return float(raw)


def _guid_for(note: dict[str, Any], *, row: int) -> str | None:
    raw = note.get("guid")
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise ImportValidationError(f"note {row}: 'guid' must be a string")
    return raw.strip() or None


def _revision_for(note: dict[str, Any], *, row: int) -> int | None:
    raw = note.get("revision")
    if raw is None:
        return None
    if not isinstance(raw, int) or isinstance(raw, bool) or raw < 1:
        raise ImportValidationError(
            f"note {row}: 'revision' must be a positive integer"
        )
    return raw


def _content_hash_for(note: dict[str, Any], *, row: int) -> str | None:
    raw = note.get("content_hash")
    if raw is None:
        return None
    if not isinstance(raw, str) or not raw.strip():
        raise ImportValidationError(
            f"note {row}: 'content_hash' must be a non-empty string"
        )
    return raw.strip()


def _options_for(
    note: dict[str, Any],
    *,
    row: int,
) -> tuple[NoteOptionInput, ...] | None:
    raw = note.get("options")
    if raw is None:
        return None
    if not isinstance(raw, list):
        raise ImportValidationError(f"note {row}: 'options' must be an array")
    options: list[NoteOptionInput] = []
    for index, option in enumerate(raw, start=1):
        if not isinstance(option, dict):
            raise ImportValidationError(
                f"note {row} option {index} must be an object"
            )
        text = _text(option.get("text"), where=f"note {row} option {index} text")
        is_correct = option.get("is_correct", False)
        if not isinstance(is_correct, bool):
            raise ImportValidationError(
                f"note {row} option {index}: 'is_correct' must be a boolean"
            )
        options.append(NoteOptionInput(text=text, is_correct=is_correct))
    return tuple(options)


def import_notes_json(
    content_service: ContentService,
    user_id: UserId,
    *,
    content: str,
    note_type_key: str,
    deck_id: UUID,
    existing_notes: str,
    match_scope: str,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    default_priority: int,
    default_retention: float | None,
) -> ImportReport:
    document = parse_notes_json(content)
    note_type = content_service.get_note_type_by_key(user_id, note_type_key)
    items: list[IncomingNote] = []
    base_errors: list[ImportIssue] = []
    for index, note in enumerate(document.notes, start=1):
        try:
            items.append(
                IncomingNote(
                    fields=_fields_for(note, note_type, row=index),
                    guid=_guid_for(note, row=index),
                    tags=_tags_for(note, row=index),
                    priority=_priority_for(note, row=index),
                    retention=_retention_for(note, row=index),
                    options=_options_for(note, row=index),
                    revision=_revision_for(note, row=index),
                    content_hash=_content_hash_for(note, row=index),
                    row=index,
                )
            )
        except ImportValidationError as exc:
            base_errors.append(
                ImportIssue(
                    code="invalid_note",
                    message=str(exc),
                    row=index,
                )
            )

    report = import_notes(
        content_service,
        user_id,
        NoteImportOptions(
            note_type_key=note_type_key,
            deck_id=deck_id,
            existing_notes=existing_notes,
            match_scope=match_scope,
            tag_all=tag_all,
            tag_updated=tag_updated,
            default_priority=default_priority,
            default_retention=default_retention,
        ),
        items,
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
