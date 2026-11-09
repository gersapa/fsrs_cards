"""Shared note-content validation.

Keeping these rules outside ``ContentService`` lets the importer validate a row
before it takes a unit of work, while the service and the importer still apply
exactly the same field and card-generation rules.
"""

from __future__ import annotations

from collections.abc import Mapping

from fsrs_cards_api.shared.media_references import media_ids_in_text

from .errors import InvalidNote
from .models import NoteType
from .note_types import cloze_ordinals
from .occlusion import card_groups, parse_occlusion


def validate_note_fields(
    note_type: NoteType,
    fields: Mapping[str, str],
) -> dict[str, str]:
    """Return the complete field map, filling omitted known fields with ""."""
    known = {field.name: field for field in note_type.fields}
    unknown = sorted(set(fields) - set(known))
    if unknown:
        raise InvalidNote(f"unknown fields: {', '.join(unknown)}")
    values: dict[str, str] = {}
    for name, field in known.items():
        raw = fields.get(name, "")
        if not isinstance(raw, str):
            raise InvalidNote(f"field {name!r} must be text")
        if field.required and not raw.strip():
            raise InvalidNote(f"field {name!r} is required")
        values[name] = raw
    return values


def generation_specs(
    note_type: NoteType,
    fields: Mapping[str, str],
) -> tuple[tuple[str, int], ...]:
    """One (template key, ordinal) per card the note type calls for."""
    specs: list[tuple[str, int]] = []
    for template in note_type.templates:
        kind = str(template.render.get("kind", "basic"))
        if kind == "cloze":
            cloze_field = str(template.render.get("field", "text"))
            ordinals = cloze_ordinals(fields.get(cloze_field, ""))
            if not ordinals:
                raise InvalidNote(
                    "cloze text must contain at least one {{cN::...}} deletion"
                )
            specs.extend((template.key, ordinal) for ordinal in ordinals)
            continue
        if kind == "image_occlusion":
            occlusion_field = str(template.render.get("field", "occlusion"))
            image_field = str(template.render.get("image_field", "image"))
            if not media_ids_in_text(fields.get(image_field, "")):
                raise InvalidNote(
                    "image occlusion: the image field must reference a media image"
                )
            document = parse_occlusion(fields.get(occlusion_field, ""))
            specs.extend(
                (template.key, ordinal)
                for ordinal in range(len(card_groups(document)))
            )
            continue
        requires = template.render.get("requires_field")
        if isinstance(requires, str) and not fields.get(requires, "").strip():
            continue
        specs.append((template.key, 0))
    if not specs:
        raise InvalidNote("the note does not generate any card yet")
    return tuple(specs)
