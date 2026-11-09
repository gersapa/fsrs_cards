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
    TemplateSegment,
)
from .note_types import CLOZE_PATTERN

_FIELD_TOKEN = re.compile(r"\{\{([^{}]+?)\}\}")

CHOICES_TOKEN = "choices"
CORRECT_ANSWERS_TOKEN = "correct_answers"
VIRTUAL_TOKENS = frozenset({CHOICES_TOKEN, CORRECT_ANSWERS_TOKEN})


def render_template(template: str, fields: Mapping[str, str]) -> str:
    return _FIELD_TOKEN.sub(
        lambda match: fields.get(match.group(1).strip(), ""),
        template,
    )


def render_template_segments(
    template: str,
    fields: Mapping[str, str],
    *,
    virtual_tokens: frozenset[str] = frozenset(),
    virtual_text: Mapping[str, str] | None = None,
) -> tuple[TemplateSegment, ...]:
    """Render a template into text runs and virtual-token markers.

    Field values are appended verbatim and never scanned again, so a note field
    containing ``{{choices}}`` cannot inject a marker. ``virtual_text`` replaces
    a token with literal text instead of a marker (used by free-recall).
    """
    substitutions = virtual_text or {}
    segments: list[TemplateSegment] = []
    buffer: list[str] = []
    position = 0
    for match in _FIELD_TOKEN.finditer(template):
        buffer.append(template[position : match.start()])
        token = match.group(1).strip()
        if token in substitutions:
            buffer.append(substitutions[token])
        elif token in virtual_tokens:
            if buffer:
                segments.append(TemplateSegment("text", "".join(buffer)))
                buffer = []
            segments.append(
                TemplateSegment(
                    CORRECT_ANSWERS_TOKEN
                    if token == CORRECT_ANSWERS_TOKEN
                    else CHOICES_TOKEN
                )
            )
        else:
            buffer.append(fields.get(token, ""))
        position = match.end()
    buffer.append(template[position:])
    trailing = "".join(buffer)
    if trailing:
        segments.append(TemplateSegment("text", trailing))
    return tuple(segments)


def segments_text(segments: Sequence[TemplateSegment]) -> str:
    return "".join(segment.text for segment in segments if segment.kind == "text")


def format_correct_answers(letters: Sequence[str]) -> str:
    labelled = [f"{letter})" for letter in letters]
    return ", ".join(labelled)


def format_answer_key(options: Sequence[NoteOption]) -> str:
    """The free-recall back key: correct choices only, in authored order.

    Letters are assigned on the spot among the correct answers; they are not
    the presentation display letters or the stored ``correct`` field letters.
    The caller supplies any label text from the template.
    """
    correct = [
        option.text
        for option in sorted(
            options, key=lambda item: getattr(item, "position", 0)
        )
        if option.is_correct
    ]
    if not correct:
        return ""
    return "\n".join(
        f"{chr(ord('a') + index)}) {text}"
        for index, text in enumerate(correct)
    )


def _answer_key_separator(template: str, token: str) -> str:
    """Keep the key rows on their own line when the label is inline."""
    for match in _FIELD_TOKEN.finditer(template):
        if match.group(1).strip() != token:
            continue
        prefix = template[: match.start()]
        if not prefix or prefix.endswith("\n"):
            return ""
        return "\n"
    return ""


def _field_based_multiple_choice(template: CardTemplate) -> bool:
    choice_fields = template.render.get("choice_fields")
    correct_field = template.render.get("correct_field")
    return (
        template.render.get("kind") == "multiple_choice"
        and isinstance(choice_fields, list)
        and len(choice_fields) > 0
        and isinstance(correct_field, str)
        and bool(correct_field)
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
        extra_field = template.render.get("extra_field")
        if isinstance(extra_field, str) and extra_field:
            extra = render_template(
                "{{" + extra_field + "}}", fields
            ).strip()
            if extra:
                # Anki's stock Cloze template appends Back Extra below the
                # revealed text: ``{{cloze:Text}}<br>\n{{Back Extra}}``.
                answer = f"{answer}<br>\n{extra}"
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

    question_template = str(template.render.get("question", ""))
    answer_template = str(template.render.get("answer", ""))
    option_content: tuple[CardOptionContent, ...] = ()
    front_segments: tuple[TemplateSegment, ...] = ()
    answer_segments: tuple[TemplateSegment, ...] = ()
    if kind == "multiple_choice":
        option_content = tuple(
            CardOptionContent(
                option_id=option.id,
                text=option.text,
                is_correct=option.is_correct,
            )
            for option in options
        )
    field_based = _field_based_multiple_choice(template)
    if field_based:
        front_segments = render_template_segments(
            question_template,
            fields,
            virtual_tokens=frozenset({CHOICES_TOKEN}),
        )
        has_choices = any(
            segment.kind == CHOICES_TOKEN for segment in front_segments
        )
        if has_choices:
            answer_segments = render_template_segments(
                answer_template,
                fields,
                virtual_tokens=VIRTUAL_TOKENS,
            )
        else:
            # Free-recall mode: the front has no choice list. The answer
            # template carries the label text; the key rows are generated on
            # the spot and placed on their own line when the label is inline.
            key = format_answer_key(options)
            if key:
                key = (
                    _answer_key_separator(
                        answer_template, CORRECT_ANSWERS_TOKEN
                    )
                    + key
                )
            answer_segments = render_template_segments(
                answer_template,
                fields,
                virtual_text={
                    CHOICES_TOKEN: "",
                    CORRECT_ANSWERS_TOKEN: key,
                },
            )
        question = segments_text(front_segments).strip()
        answer = segments_text(answer_segments).strip()
    else:
        question = render_template(question_template, fields)
        answer = render_template(answer_template, fields)
        if kind == "multiple_choice":
            # Legacy option-row types keep the joined correct-option answer.
            correct = [option.text for option in options if option.is_correct]
            answer = " / ".join(correct) if correct else answer
            front_segments = (
                TemplateSegment("text", question),
                TemplateSegment(CHOICES_TOKEN),
            )
            answer_segments = (
                TemplateSegment("text", answer),
                TemplateSegment(CHOICES_TOKEN),
                TemplateSegment(CORRECT_ANSWERS_TOKEN),
            )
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
        front_segments=front_segments,
        answer_segments=answer_segments,
    )
