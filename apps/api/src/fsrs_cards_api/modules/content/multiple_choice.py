"""Field-based multiple-choice authoring.

The note type declares the choice slots and the correct-answer field in its
template render document; this module turns those fields into the option rows
that the existing presentation service already understands.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass

from .errors import InvalidNote
from .models import NoteType

_LETTER_PREFIX = re.compile(r"^\s*([a-hA-H])\s*[.)]\s*(.*)$", re.DOTALL)
_CORRECT_ONLY = re.compile(r"[\s(),;./|a-hA-H]+")


@dataclass(frozen=True, slots=True)
class ChoiceSpec:
    fields: tuple[str, ...]
    correct_field: str

    def letter(self, slot: int) -> str:
        return chr(ord("a") + slot)


@dataclass(frozen=True, slots=True)
class DerivedOption:
    slot: int
    text: str
    is_correct: bool


def choice_spec(note_type: NoteType) -> ChoiceSpec | None:
    """Return the field-based MC spec declared by a template, if any."""
    field_names = set(note_type.field_names)
    for template in note_type.templates:
        render = template.render
        if render.get("kind") != "multiple_choice":
            continue
        raw_fields = render.get("choice_fields")
        correct_field = render.get("correct_field")
        if not isinstance(raw_fields, (list, tuple)) or not raw_fields:
            continue
        if not isinstance(correct_field, str) or not correct_field:
            continue
        fields = tuple(str(name) for name in raw_fields)
        if any(name not in field_names for name in fields):
            continue
        if correct_field not in field_names:
            continue
        return ChoiceSpec(fields=fields, correct_field=correct_field)
    return None


def strip_letter_prefix(value: str, slot: int, *, strict: bool = False) -> str:
    """Drop an optional ``a.``/``b)`` authoring prefix and validate its letter."""
    expected = chr(ord("a") + slot)
    match = _LETTER_PREFIX.match(value)
    if match is None:
        if strict and value.strip():
            raise InvalidNote(
                f"choice field {slot + 1} must begin with {expected!r}."
            )
        return value.strip()
    letter = match.group(1).lower()
    if letter != expected:
        raise InvalidNote(
            f"choice field {slot + 1} expects the letter {expected!r}, got {letter!r}"
        )
    return match.group(2).strip()


def parse_correct(value: str, *, strict: bool = False) -> tuple[str, ...]:
    """Parse ``(c)``, ``(b)(c)``, ``b,c``, or ``bc`` into sorted letters."""
    raw = value.strip()
    if not raw:
        raise InvalidNote("at least one correct choice is required")
    if strict and re.fullmatch(r"(?:\s*\([a-hA-H]\))+", raw) is None:
        raise InvalidNote(
            "the correct column must use (c) or (b)(c)"
        )
    if _CORRECT_ONLY.fullmatch(raw) is None:
        raise InvalidNote(
            "the correct field accepts only choice letters, e.g. (c) or (b)(c)"
        )
    letters = sorted(
        {match.group(0).lower() for match in re.finditer(r"[a-hA-H]", raw)}
    )
    if not letters:
        raise InvalidNote("at least one correct choice is required")
    return tuple(letters)


def normalize_fields(
    note_type: NoteType,
    values: Mapping[str, str],
    *,
    strict: bool = False,
) -> dict[str, str]:
    """Strip authoring prefixes and canonicalize the correct letters."""
    spec = choice_spec(note_type)
    if spec is None:
        return dict(values)
    normalized = dict(values)
    for slot, field in enumerate(spec.fields):
        normalized[field] = strip_letter_prefix(
            values.get(field, ""), slot, strict=strict
        )
    normalized[spec.correct_field] = ",".join(
        parse_correct(values.get(spec.correct_field, ""), strict=strict)
    )
    return normalized


def derive_options(
    note_type: NoteType,
    values: Mapping[str, str],
    spec: ChoiceSpec | None = None,
    *,
    strict: bool = False,
) -> tuple[DerivedOption, ...]:
    """Validate the choice fields and return one option per non-empty slot."""
    resolved = spec if spec is not None else choice_spec(note_type)
    if resolved is None:
        return ()
    choices: list[tuple[int, str]] = []
    for slot, field in enumerate(resolved.fields):
        text = strip_letter_prefix(
            values.get(field, ""), slot, strict=strict
        )
        if text:
            choices.append((slot, text))

    slots = {slot for slot, _text in choices}
    if 0 not in slots or 1 not in slots:
        raise InvalidNote("choice_1 and choice_2 are required")

    seen: dict[str, int] = {}
    for slot, text in choices:
        key = text.casefold()
        if key in seen:
            previous = seen[key]
            raise InvalidNote(
                f"choice {chr(ord('A') + slot)} duplicates "
                f"choice {chr(ord('A') + previous)}"
            )
        seen[key] = slot

    correct = set(
        parse_correct(
            values.get(resolved.correct_field, ""),
            strict=strict,
        )
    )
    for letter in correct:
        if ord(letter) - ord("a") not in slots:
            raise InvalidNote(f"correct choice {letter!r} has no text")
    if not note_type.allows_multiple_correct and len(correct) != 1:
        raise InvalidNote("this note type accepts exactly one correct answer")

    return tuple(
        DerivedOption(
            slot=slot,
            text=text,
            is_correct=chr(ord("a") + slot) in correct,
        )
        for slot, text in choices
    )
