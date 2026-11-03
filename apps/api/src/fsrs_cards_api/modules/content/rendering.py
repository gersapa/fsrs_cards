"""Render note content for review presentation.

Templates carry the render kind, so built-in, cloned, and custom note types go
through the same path. Multiple-choice option reshuffling happens in the
presentation service; here options keep authoring order and correctness is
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

_FIELD_TOKEN = re.compile(r"\{\{([^{}]+?)\}\}")


def render_template(template: str, fields: Mapping[str, str]) -> str:
    return _FIELD_TOKEN.sub(
        lambda match: fields.get(match.group(1).strip(), ""),
        template,
    )


def cloze_question(text: str, ordinal: int) -> str:
    def replace(match: re.Match[str]) -> str:
        if int(match.group(1)) == ordinal:
            hint = match.group(3)
            return f"[{hint}]" if hint else "[...]"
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
    kind = str(template.render.get("kind", "basic"))
    answer_mode = template.render.get("answer_mode")
    if kind == "cloze":
        cloze_field = str(template.render.get("field", "text"))
        text = fields.get(cloze_field, "")
        question = cloze_question(text, definition.ordinal)
        answer = cloze_answer(text)
        return CardContent(
            card_id=definition.fsrs_card_id,
            card_definition_id=definition.id,
            note_id=note.id,
            note_type=note_type.key,
            note_type_name=note_type.name,
            template=definition.template_key,
            template_name=template.name,
            ordinal=definition.ordinal,
            question=question,
            answer=answer,
            kind="cloze",
            allows_multiple_correct=note_type.allows_multiple_correct,
            css=str(template.render.get("css", "")),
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
    if kind == "multiple_choice":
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
        note_type_name=note_type.name,
        template=definition.template_key,
        template_name=template.name,
        ordinal=definition.ordinal,
        question=question or fields.get("prompt", ""),
        answer=answer,
        options=option_content,
        kind=kind,
        answer_mode=str(answer_mode) if answer_mode else None,
        allows_multiple_correct=note_type.allows_multiple_correct,
        css=str(template.render.get("css", "")),
    )
