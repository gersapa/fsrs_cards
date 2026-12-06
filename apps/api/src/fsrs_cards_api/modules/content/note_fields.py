"""Recognise the note fields that render as dedicated card blocks.

A note type may carry a learner note and an assistant note. They are ordinary
text fields; the presentation role is inferred from the field name so no
schema, stored role, or per-template binding is needed. Keep this matcher and
``apps/workbench/src/noteTypes/noteFields.ts`` in lockstep: the shared template
fixtures exercise both.

Only exact aliases match. A field renamed to anything else loses the treatment
by design.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Literal

NoteFieldRole = Literal["user", "ai"]

USER_NOTE_KIND = "user_note"
AI_NOTE_KIND = "ai_note"
NOTE_FIELD_KINDS = frozenset({USER_NOTE_KIND, AI_NOTE_KIND})
TEXTUAL_RUN_KINDS = frozenset({"text", USER_NOTE_KIND, AI_NOTE_KIND})
NOTE_FIELD_LABELS: dict[NoteFieldRole, str] = {
    "user": "User note",
    "ai": "AI note",
}

_USER_NOTE_NAMES = frozenset({"user note", "user notes"})
_AI_NOTE_NAMES = frozenset(
    {"ai note", "ai notes", "agent note", "agent notes"}
)
_SEPARATORS = re.compile(r"[_-]+")
_SPACES = re.compile(r"\s+")


def normalize_note_field_name(name: str) -> str:
    """Fold case, Unicode width, and the separators field names mix freely."""
    normalized = unicodedata.normalize("NFKC", name).casefold()
    normalized = _SEPARATORS.sub(" ", normalized)
    return _SPACES.sub(" ", normalized).strip()


def note_field_role(name: str) -> NoteFieldRole | None:
    normalized = normalize_note_field_name(name)
    if normalized in _USER_NOTE_NAMES:
        return "user"
    if normalized in _AI_NOTE_NAMES:
        return "ai"
    return None


def note_field_kind(name: str) -> str | None:
    """The render-run kind for a note field, or ``None`` for an ordinary field."""
    role = note_field_role(name)
    if role == "user":
        return USER_NOTE_KIND
    if role == "ai":
        return AI_NOTE_KIND
    return None
