"""Portable single-file note type documents.

The format is deliberately ID-free: it carries the fields, templates, and options
needed to reconstruct one note type anywhere, and no note, card, deck, media, or
review data. Importing a document always creates a new custom note type.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.modules.content.models import NoteType, NoteTypeField
from fsrs_cards_api.modules.content.note_type_definition import (
    NoteTypeDefinition,
    NoteTypeTemplateDefinition,
    note_type_definition,
)
from fsrs_cards_api.modules.content.note_types import NOTE_TYPE_SCHEMA_VERSION

from .errors import (
    ImportValidationError,
    NoteTypeFileTooLarge,
    UnsupportedFormatVersion,
)
from .schemas import (
    NoteTypeDefinitionFieldOut,
    NoteTypeDefinitionOut,
    NoteTypeDefinitionTemplateOut,
    NoteTypeDocumentOut,
    NoteTypeSourceOut,
)

NOTE_TYPE_FORMAT = "fsrs-cards-note-type"
NOTE_TYPE_FORMAT_VERSION = 1
MAX_NOTE_TYPE_DOCUMENT_BYTES = 4 * 1024 * 1024

_ROOT_KEYS = {"format", "format_version", "exported_at", "source", "note_type"}
_SOURCE_KEYS = {"app", "library_schema_version", "kind", "key"}
_KNOWN_RENDER_KEYS = {
    "kind",
    "question",
    "answer",
    "requires_field",
    "answer_mode",
    "css",
    "field",
    "image_field",
    "header_field",
    "extra_field",
    "choice_fields",
    "correct_field",
}


@dataclass(frozen=True, slots=True)
class ParsedNoteTypeDocument:
    definition: NoteTypeDefinition
    exported_at: str | None
    source_kind: Literal["builtin", "custom"] | None
    source_key: str | None
    warnings: tuple[str, ...]


class _FieldIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    name: str
    field_type: str = "text"
    required: bool = False
    ordinal: int | None = None
    description: str | None = None
    font_name: str | None = None
    font_size: int | None = None
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


class _TemplateIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    key: str
    name: str
    ordinal: int | None = None
    render: dict[str, Any] = Field(default_factory=dict)


class _DefinitionIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    name: str
    schema_version: int = NOTE_TYPE_SCHEMA_VERSION
    latex_header: str | None = None
    latex_footer: str | None = None
    latex_svg: bool = False
    sort_field_ordinal: int = 0
    allows_multiple_correct: bool = False
    quick_add: bool = False
    fields: list[_FieldIn]
    templates: list[_TemplateIn]


class _DocumentIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    note_type: _DefinitionIn
    exported_at: str | None = None
    source: dict[str, Any] | None = None


def _validation_message(exc: ValidationError) -> str:
    error = exc.errors()[0]
    location = ".".join(str(part) for part in error.get("loc", ()))
    message = str(error.get("msg", "invalid value"))
    return f"{location}: {message}" if location else message


def note_type_document(
    note_type: NoteType,
    *,
    exported_at: datetime,
) -> NoteTypeDocumentOut:
    """Build the portable document for a resolved note type."""
    definition = note_type_definition(note_type)
    return NoteTypeDocumentOut(
        exported_at=exported_at.isoformat(),
        source=NoteTypeSourceOut(
            library_schema_version=EXPECTED_SCHEMA_VERSION,
            kind="builtin" if note_type.is_builtin else "custom",
            key=note_type.key,
        ),
        note_type=NoteTypeDefinitionOut(
            name=definition.name,
            schema_version=definition.schema_version,
            latex_header=definition.latex_header,
            latex_footer=definition.latex_footer,
            latex_svg=definition.latex_svg,
            sort_field_ordinal=definition.sort_field_ordinal,
            allows_multiple_correct=definition.allows_multiple_correct,
            quick_add=definition.quick_add,
            fields=[
                NoteTypeDefinitionFieldOut(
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
                )
                for field in definition.fields
            ],
            templates=[
                NoteTypeDefinitionTemplateOut(
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=dict(template.render),
                )
                for template in definition.templates
            ],
        ),
    )


def parse_note_type_document(content: str) -> dict[str, Any]:
    """Validate the envelope and return the raw JSON object."""
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_NOTE_TYPE_DOCUMENT_BYTES:
        raise NoteTypeFileTooLarge(MAX_NOTE_TYPE_DOCUMENT_BYTES)
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            f"the file is not valid JSON: {exc.msg} at line {exc.lineno}"
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the JSON root must be an object")
    if payload.get("format") != NOTE_TYPE_FORMAT:
        raise ImportValidationError(
            f"expected format {NOTE_TYPE_FORMAT!r}; this is not a note type file"
        )
    version = payload.get("format_version")
    if not isinstance(version, int) or isinstance(version, bool):
        raise ImportValidationError("format_version must be an integer")
    if version != NOTE_TYPE_FORMAT_VERSION:
        raise UnsupportedFormatVersion(str(version))
    note_type = payload.get("note_type")
    if not isinstance(note_type, dict):
        raise ImportValidationError("note_type must be an object")
    return payload


def decode_note_type_document(
    payload: Mapping[str, Any],
) -> ParsedNoteTypeDocument:
    """Decode an envelope payload into an ID-free definition."""
    try:
        document = _DocumentIn.model_validate(payload)
    except ValidationError as exc:
        raise ImportValidationError(_validation_message(exc)) from exc

    warnings: list[str] = []
    for key in (document.model_extra or {}):
        if key not in _ROOT_KEYS:
            warnings.append(f"Unknown document key {key!r} was ignored.")

    definition_data = document.note_type
    for key in (definition_data.model_extra or {}):
        warnings.append(f"Unknown note type key {key!r} was ignored.")

    source = document.source or {}
    for key in source:
        if key not in _SOURCE_KEYS:
            warnings.append(f"Unknown source key {key!r} was ignored.")
    source_kind: Literal["builtin", "custom"] | None = None
    kind_value = source.get("kind")
    if kind_value == "builtin":
        source_kind = "builtin"
    elif kind_value == "custom":
        source_kind = "custom"
    elif kind_value is not None:
        warnings.append("The source kind is not recognized and was ignored.")
    source_key: str | None = None
    key_value = source.get("key")
    if isinstance(key_value, str):
        source_key = key_value

    fields: list[NoteTypeField] = []
    for index, item in enumerate(definition_data.fields):
        for key in (item.model_extra or {}):
            warnings.append(f"Unknown field key {key!r} was ignored.")
        fields.append(
            NoteTypeField(
                name=item.name,
                field_type=item.field_type,
                required=item.required,
                ordinal=index if item.ordinal is None else item.ordinal,
                description=item.description,
                font_name=item.font_name,
                font_size=item.font_size,
                html_editor=item.html_editor,
                rtl=item.rtl,
                collapsed=item.collapsed,
                exclude_from_search=item.exclude_from_search,
            )
        )

    templates: list[NoteTypeTemplateDefinition] = []
    for template_index, template_item in enumerate(definition_data.templates):
        for key in (template_item.model_extra or {}):
            warnings.append(f"Unknown template key {key!r} was ignored.")
        render = dict(template_item.render)
        for key in list(render):
            if key not in _KNOWN_RENDER_KEYS:
                warnings.append(f"Unknown render key {key!r} was preserved.")
            elif render[key] is None:
                del render[key]
        templates.append(
            NoteTypeTemplateDefinition(
                key=template_item.key,
                name=template_item.name,
                ordinal=(
                    template_index
                    if template_item.ordinal is None
                    else template_item.ordinal
                ),
                render=render,
            )
        )

    return ParsedNoteTypeDocument(
        definition=NoteTypeDefinition(
            name=definition_data.name,
            schema_version=definition_data.schema_version,
            fields=tuple(fields),
            templates=tuple(templates),
            latex_header=definition_data.latex_header,
            latex_footer=definition_data.latex_footer,
            latex_svg=definition_data.latex_svg,
            sort_field_ordinal=definition_data.sort_field_ordinal,
            allows_multiple_correct=definition_data.allows_multiple_correct,
            quick_add=definition_data.quick_add,
        ),
        exported_at=document.exported_at,
        source_kind=source_kind,
        source_key=source_key,
        warnings=tuple(warnings),
    )
