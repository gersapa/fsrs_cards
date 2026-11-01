"""Built-in note types: code-defined definitions seeded into the library.

The tables are authoritative at runtime so custom note types can later be added
without a schema fork; this module is the source for the built-in rows and for
stable IDs used by migrations.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from uuid import UUID

NOTE_TYPE_SCHEMA_VERSION = 1
FIELDS_SCHEMA_VERSION = 1

BASIC_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000001")
BASIC_REVERSED_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000002")
CLOZE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000003")
MULTIPLE_CHOICE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000004")

BASIC_FORWARD_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001101")
BASIC_REVERSED_FORWARD_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001201")
BASIC_REVERSED_REVERSE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001202")
CLOZE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001301")
MULTIPLE_CHOICE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001401")

CLOZE_PATTERN = re.compile(r"\{\{c(\d+)::(.+?)\}\}", re.DOTALL)


@dataclass(frozen=True, slots=True)
class BuiltinField:
    name: str
    field_type: str
    required: bool


@dataclass(frozen=True, slots=True)
class BuiltinTemplate:
    id: UUID
    key: str
    name: str
    ordinal: int
    render: dict[str, Any]


@dataclass(frozen=True, slots=True)
class BuiltinNoteType:
    id: UUID
    key: str
    name: str
    fields: tuple[BuiltinField, ...]
    templates: tuple[BuiltinTemplate, ...]


BUILTIN_NOTE_TYPES: tuple[BuiltinNoteType, ...] = (
    BuiltinNoteType(
        id=BASIC_NOTE_TYPE_ID,
        key="basic",
        name="Basic",
        fields=(
            BuiltinField("front", "text", True),
            BuiltinField("back", "text", True),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_FORWARD_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": "{{back}}"},
            ),
        ),
    ),
    BuiltinNoteType(
        id=BASIC_REVERSED_NOTE_TYPE_ID,
        key="basic_reversed",
        name="Basic + Reversed",
        fields=(
            BuiltinField("front", "text", True),
            BuiltinField("back", "text", True),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_REVERSED_FORWARD_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": "{{back}}"},
            ),
            BuiltinTemplate(
                id=BASIC_REVERSED_REVERSE_TEMPLATE_ID,
                key="basic_reverse",
                name="Reverse",
                ordinal=1,
                render={"kind": "basic", "question": "{{back}}", "answer": "{{front}}"},
            ),
        ),
    ),
    BuiltinNoteType(
        id=CLOZE_NOTE_TYPE_ID,
        key="cloze",
        name="Cloze",
        fields=(BuiltinField("text", "text", True),),
        templates=(
            BuiltinTemplate(
                id=CLOZE_TEMPLATE_ID,
                key="cloze",
                name="Cloze",
                ordinal=0,
                render={"kind": "cloze"},
            ),
        ),
    ),
    BuiltinNoteType(
        id=MULTIPLE_CHOICE_NOTE_TYPE_ID,
        key="multiple_choice",
        name="Multiple Choice",
        fields=(BuiltinField("prompt", "text", True),),
        templates=(
            BuiltinTemplate(
                id=MULTIPLE_CHOICE_TEMPLATE_ID,
                key="mc_single",
                name="Multiple Choice",
                ordinal=0,
                render={"kind": "multiple_choice", "question": "{{prompt}}"},
            ),
        ),
    ),
)


def cloze_ordinals(text: str) -> tuple[int, ...]:
    """Return the distinct cloze ordinals in authoring order."""
    return tuple(sorted({int(match.group(1)) for match in CLOZE_PATTERN.finditer(text)}))


def note_type_by_key(key: str) -> BuiltinNoteType | None:
    for note_type in BUILTIN_NOTE_TYPES:
        if note_type.key == key:
            return note_type
    return None
