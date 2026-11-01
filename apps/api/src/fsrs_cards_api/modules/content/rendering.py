"""Render note content for review presentation.

Slice 3 uses reveal-then-self-rate for every note type. Multiple-choice option
reshuffling is slice 4; here options keep authoring order and correctness is
included only after the answer is revealed by the client.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

from .models import (
    CardContent,
    CardDefinition,
    CardOptionContent,
    CardTemplate,
    Note,
    NoteOption,
    NoteType,
)
from .note_types import CLOZE_PATTERN

_FIELD_TOKEN = re.compile(r"\{\{(\w+)\}\}")


def render_template(template: str, fields: Mapping[str, str]) -> str:
    return _FIELD_TOKEN.sub(lambda match: fields.get(match.group(1), ""), template)


def cloze_question(text: str, ordinal: int) -> str:
    def replace(match: re.Match[str]) -> str:
        if int(match.group(1)) == ordinal:
            return "[...]"
        return match.group(2)

    return CLOZE_PATTERN.sub(replace, text)


def cloze_answer(text: str) -> str:
    return CLOZE_PATTERN.sub(lambda match: match.group(2), text)


def build_card_content(
    definition: CardDefinition,
    template: CardTemplate,
    note: Note,
    note_type: NoteType,
    options: Sequence[NoteOption],
) -> CardContent:
    fields = note.fields
    if note_type.key == "cloze":
        text = fields.get("text", "")
        question = cloze_question(text, definition.ordinal)
        answer = cloze_answer(text)
        return CardContent(
            card_id=definition.fsrs_card_id,
            card_definition_id=definition.id,
            note_id=note.id,
            note_type=note_type.key,
            template=definition.template_key,
            ordinal=definition.ordinal,
            question=question,
            answer=answer,
        )

    question = render_template(
        str(template.render.get("question", "")),
        fields,
    )
    answer = render_template(
        str(template.render.get("answer", "")),
        fields,
    )
    option_content: tuple[CardOptionContent, ...] = ()
    if note_type.key == "multiple_choice":
        option_content = tuple(
            CardOptionContent(
                option_id=option.id,
                text=option.text,
                is_correct=option.is_correct,
            )
            for option in options
        )
        correct = [option.text for option in options if option.is_correct]
        answer = " / ".join(correct) if correct else answer
    return CardContent(
        card_id=definition.fsrs_card_id,
        card_definition_id=definition.id,
        note_id=note.id,
        note_type=note_type.key,
        template=definition.template_key,
        ordinal=definition.ordinal,
        question=question or fields.get("prompt", ""),
        answer=answer,
        options=option_content,
    )
