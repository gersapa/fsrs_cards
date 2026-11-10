"""The `media:<uuid>` reference grammar shared by content and media."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

MEDIA_REF_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])media:"
    r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
    re.IGNORECASE,
)


def media_ids_in_text(text: str) -> set[UUID]:
    found: set[UUID] = set()
    for match in MEDIA_REF_PATTERN.finditer(text):
        try:
            found.add(UUID(match.group(1)))
        except ValueError:
            continue
    return found


def media_ids_in_fields(fields: object) -> set[UUID]:
    """Extract media ids from a stored note field envelope or a bare mapping."""
    if not isinstance(fields, Mapping):
        return set()
    values = fields.get("values")
    if not isinstance(values, Mapping):
        values = fields
    found: set[UUID] = set()
    for value in values.values():
        if isinstance(value, str):
            found.update(media_ids_in_text(value))
    return found


@dataclass(frozen=True, slots=True)
class MediaUsageReference:
    note_id: UUID
    title: str
    deck_id: UUID
    deck_path: str
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class MediaUsageReferencePage:
    items: tuple[MediaUsageReference, ...]
    total: int

