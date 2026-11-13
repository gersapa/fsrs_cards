"""ID-free note type definitions used by portable transfer formats.

A definition snapshots everything a note type needs to be reconstructed in another
library: its name, fields, templates, and per-type options. It deliberately carries
no database IDs, key, user, notes, media, or review history, so importing one never
depends on rows that exist in the exporting library.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from fsrs_core.kernel.ids import UserId

from .models import CardTemplate, NoteType, NoteTypeField
from .note_types import NOTE_TYPE_SCHEMA_VERSION

NOTE_TYPE_NAME_LIMIT = 100


@dataclass(frozen=True, slots=True)
class NoteTypeTemplateDefinition:
    """One card template without its database ID."""

    key: str
    name: str
    ordinal: int
    render: Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class NoteTypeDefinition:
    """A complete, portable note type."""

    name: str
    schema_version: int = NOTE_TYPE_SCHEMA_VERSION
    fields: tuple[NoteTypeField, ...] = ()
    templates: tuple[NoteTypeTemplateDefinition, ...] = ()
    latex_header: str | None = None
    latex_footer: str | None = None
    latex_svg: bool = False
    sort_field_ordinal: int = 0
    allows_multiple_correct: bool = False
    quick_add: bool = False


def note_type_definition(note_type: NoteType) -> NoteTypeDefinition:
    """Snapshot a resolved ``NoteType`` without IDs or built-in identity."""
    return NoteTypeDefinition(
        name=note_type.name,
        schema_version=note_type.schema_version,
        fields=tuple(note_type.fields),
        templates=tuple(
            NoteTypeTemplateDefinition(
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


def build_note_type_from_definition(
    definition: NoteTypeDefinition,
    *,
    user_id: UserId,
    name: str,
    key: str,
) -> NoteType:
    """Create a user-owned ``NoteType`` with fresh type and template IDs."""
    return NoteType(
        id=uuid4(),
        user_id=user_id,
        key=key,
        name=name,
        schema_version=NOTE_TYPE_SCHEMA_VERSION,
        fields=definition.fields,
        templates=tuple(
            CardTemplate(
                id=uuid4(),
                key=template.key,
                name=template.name,
                ordinal=template.ordinal,
                render=dict(template.render),
            )
            for template in definition.templates
        ),
        latex_header=definition.latex_header,
        latex_footer=definition.latex_footer,
        latex_svg=definition.latex_svg,
        sort_field_ordinal=definition.sort_field_ordinal,
        allows_multiple_correct=definition.allows_multiple_correct,
        quick_add=definition.quick_add,
    )


def suffixed_note_type_name(
    base: str,
    taken: Collection[str],
    *,
    label: str = "imported",
) -> str:
    """Return a free name such as ``<base> (label)`` or ``<base> (label 2)``.

    ``taken`` holds case-folded names. The base is trimmed so the suffix still fits
    the 100-character note-type name limit.
    """
    folded = {name.casefold() for name in taken}
    index = 1
    while True:
        suffix = f" ({label})" if index == 1 else f" ({label} {index})"
        trimmed = base[: NOTE_TYPE_NAME_LIMIT - len(suffix)].rstrip()
        candidate = f"{trimmed}{suffix}"
        if candidate.casefold() not in folded:
            return candidate
        index += 1
