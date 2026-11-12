"""Field-based multiple-choice authoring.

Choice fields are the note-type fields named ``choice_1`` through ``choice_12``;
the template names the correct-answer field. This module turns those fields into
the option rows that the existing presentation service already understands.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass

from .errors import InvalidNote
from .models import NoteType

MAX_CHOICES = 12
CHOICE_NAME_PATTERN = re.compile(r"^choice_(1[0-2]|[1-9])$")
_LETTER_PREFIX = re.compile(r"^\s*([a-lA-L])\s*[.)]\s*(.*)$", re.DOTALL)
_CORRECT_ONLY = re.compile(r"[\s(),;./|a-lA-L]+")
_CORRECT_LETTERS = re.compile(r"[a-lA-L]")


def choice_number(name: str) -> int | None:
    match = CHOICE_NAME_PATTERN.fullmatch(name)
    return int(match.group(1)) if match is not None else None


def choice_letter(number: int) -> str:
    """The authoring letter for a choice number (choice_1 = a … choice_12 = l)."""
    return chr(ord("a") + number - 1)


@dataclass(frozen=True, slots=True)
class ChoiceSpec:
    fields: tuple[str, ...]
    correct_field: str

    def letter(self, field: str) -> str:
        number = choice_number(field)
        if number is None:
            raise InvalidNote(f"{field!r} is not a choice field")
        return choice_letter(number)


@dataclass(frozen=True, slots=True)
class DerivedOption:
    slot: int
    text: str
    is_correct: bool


def choice_spec(note_type: NoteType) -> ChoiceSpec | None:
    """Return the field-based MC spec declared by the note type, if any.

    Choices come from field names, not the template's legacy ``choice_fields``
    marker. The template still supplies the ``correct_field``.
    """
    field_names = set(note_type.field_names)
    choices = tuple(
        sorted(
            (
                field.name
                for field in note_type.fields
                if choice_number(field.name) is not None
            ),
            key=lambda name: choice_number(name) or 0,
        )
    )
    if not choices:
        return None
    for template in note_type.templates:
        render = template.render
        if render.get("kind") != "multiple_choice":
            continue
        correct_field = render.get("correct_field")
        if not isinstance(correct_field, str) or not correct_field:
            continue
        if correct_field not in field_names:
            continue
        return ChoiceSpec(fields=choices, correct_field=correct_field)
    return None


def strip_letter_prefix(value: str, number: int, *, strict: bool = False) -> str:
    """Drop an optional ``a.``/``b)`` prefix and validate its expected letter."""
    expected = choice_letter(number)
    match = _LETTER_PREFIX.match(value)
    if match is None:
        if strict and value.strip():
            raise InvalidNote(
                f"choice field {number} must begin with {expected!r}."
            )
        return value.strip()
    letter = match.group(1).lower()
    if letter != expected:
        raise InvalidNote(
            f"choice field {number} expects the letter {expected!r}, got {letter!r}"
        )
    return match.group(2).strip()


def parse_correct(value: str, *, strict: bool = False) -> tuple[str, ...]:
    """Parse ``(c)``, ``(b)(c)``, ``b,c``, or ``bc`` into sorted letters."""
    raw = value.strip()
    if not raw:
        raise InvalidNote("at least one correct choice is required")
    if strict and re.fullmatch(r"(?:\s*\([a-lA-L]\))+", raw) is None:
        raise InvalidNote(
            "the correct column must use (c) or (b)(c)"
        )
    if _CORRECT_ONLY.fullmatch(raw) is None:
        raise InvalidNote(
            "the correct field accepts only choice letters, e.g. (c) or (b)(c)"
        )
    letters = sorted(
        {match.group(0).lower() for match in _CORRECT_LETTERS.finditer(raw)}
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
    for field in spec.fields:
        number = choice_number(field)
        if number is None:
            continue
        normalized[field] = strip_letter_prefix(
            values.get(field, ""), number, strict=strict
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
    """Validate the choice fields and return one option per non-empty choice."""
    resolved = spec if spec is not None else choice_spec(note_type)
    if resolved is None:
        return ()
    choices: list[tuple[int, str]] = []
    for field in resolved.fields:
        number = choice_number(field)
        if number is None:
            continue
        text = strip_letter_prefix(
            values.get(field, ""), number, strict=strict
        )
        if text:
            choices.append((number, text))

    numbers = {number for number, _text in choices}
    if len(choices) < 2:
        raise InvalidNote("at least two non-empty choices are required")

    seen: dict[str, int] = {}
    for number, text in choices:
        key = text.casefold()
        if key in seen:
            previous = seen[key]
            raise InvalidNote(
                f"choice {choice_letter(number).upper()} duplicates "
                f"choice {choice_letter(previous).upper()}"
            )
        seen[key] = number

    correct = set(
        parse_correct(
            values.get(resolved.correct_field, ""),
            strict=strict,
        )
    )
    for letter in correct:
        number = ord(letter) - ord("a") + 1
        if number not in numbers:
            raise InvalidNote(
                f"correct choice {letter!r} has no choice_{number}"
            )
    if not note_type.allows_multiple_correct and len(correct) != 1:
        raise InvalidNote("this note type accepts exactly one correct answer")

    return tuple(
        DerivedOption(
            slot=number - 1,
            text=text,
            is_correct=choice_letter(number) in correct,
        )
        for number, text in choices
    )
