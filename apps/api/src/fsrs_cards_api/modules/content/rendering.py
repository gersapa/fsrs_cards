"""Render note content for review presentation.

Templates carry the render kind, so built-in, cloned, and custom note types go
through the same path. Multiple-choice option reshuffling happens in the
presentation service; here options keep authoring order and correctness is
included only after the answer is revealed by the client.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence

from fsrs_cards_api.shared.media_references import MEDIA_REF_PATTERN

from .models import (
    CardContent,
    CardDefinition,
    CardOptionContent,
    CardTemplate,
    Note,
    NoteOption,
    NoteType,
    OcclusionContent,
    OcclusionShapeContent,
    TemplateSegment,
)
from .multiple_choice import choice_spec
from .note_fields import TEXTUAL_RUN_KINDS
from .note_types import CLOZE_PATTERN, SOURCE_FIELD
from .occlusion import (
    MODE_HIDE_ALL_REVEAL_ALL,
    card_groups,
    parse_occlusion,
)
from .template_language import (
    RenderRun,
    parse_template,
    render_template_runs,
)
from .template_language import (
    runs_text as language_runs_text,
)

# Anki's answer separator. The answer-only render drops it so the typed
# comparison and the cards-table export see just the answer content.
ANSWER_SEPARATOR = re.compile(
    r"<hr\b[^>]*\bid\s*=\s*[\"']?answer[\"']?[^>]*>", re.IGNORECASE
)

# The stock back templates append the source after the answer. The source is
# presentation metadata, so the answer-only render (typed comparison and the
# cards-table export) drops it.
SOURCE_SUFFIX = re.compile(
    rf"\n*\{{\{{\s*{re.escape(SOURCE_FIELD)}\s*\}}\}}\s*$"
)

_FIELD_TOKEN = re.compile(r"\{\{([^{}]+?)\}\}")
_IMAGE_ALT = re.compile(r"!\[([^\]]*)\]\(\s*media:")

CHOICES_TOKEN = "choices"
CORRECT_ANSWERS_TOKEN = "correct_answers"
VIRTUAL_TOKENS = frozenset({CHOICES_TOKEN, CORRECT_ANSWERS_TOKEN})


def first_media_id(text: str) -> str:
    match = MEDIA_REF_PATTERN.search(text)
    return match.group(1) if match else ""


def image_alt_text(text: str) -> str:
    match = _IMAGE_ALT.search(text)
    return match.group(1).strip() if match else ""


def render_template(
    template: str,
    fields: Mapping[str, str],
    *,
    specials: Mapping[str, str] | None = None,
) -> str:
    runs = render_template_runs(
        parse_template(template),
        fields=fields,
        specials=specials,
    )
    return language_runs_text(runs)


def _segments_from_runs(runs: Sequence[RenderRun]) -> tuple[TemplateSegment, ...]:
    return tuple(
        TemplateSegment(run.kind, run.text, run.modifiers) for run in runs
    )


def render_template_segments(
    template: str,
    fields: Mapping[str, str],
    *,
    virtual_tokens: frozenset[str] = frozenset(),
    virtual_text: Mapping[str, str] | None = None,
    specials: Mapping[str, str] | None = None,
    front_side: Sequence[RenderRun] = (),
) -> tuple[TemplateSegment, ...]:
    """Render a template into text runs, markers, and interactive segments.

    Field values are appended verbatim and never scanned again, so a note field
    containing ``{{choices}}`` cannot inject a marker. ``virtual_text`` replaces
    a token with literal text instead of a marker (used by free-recall).
    """
    runs = render_template_runs(
        parse_template(template),
        fields=fields,
        specials=specials,
        virtual_tokens=virtual_tokens,
        virtual_text=virtual_text,
        front_side=front_side,
    )
    return _segments_from_runs(runs)


def segments_text(segments: Sequence[TemplateSegment]) -> str:
    """Join textual segments; note blocks are card content, not markers."""
    return "".join(
        segment.text
        for segment in segments
        if segment.kind in TEXTUAL_RUN_KINDS
    )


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


def _field_based_multiple_choice(note_type: NoteType) -> bool:
    """A Multiple Choice type is field-based when choice_n fields + correct_field exist."""
    return choice_spec(note_type) is not None


def cloze_question(text: str, ordinal: int) -> str:
    def replace(match: re.Match[str]) -> str:
        if int(match.group(1)) == ordinal:
            hint = match.group(3)
            return f"[{hint}]" if hint else "[...]"
        return match.group(2)

    return CLOZE_PATTERN.sub(replace, text)


def cloze_answer(text: str) -> str:
    return CLOZE_PATTERN.sub(lambda match: match.group(2), text)


def _render_runs(
    template: str,
    fields: Mapping[str, str],
    *,
    specials: Mapping[str, str] | None,
    virtual_tokens: frozenset[str] = frozenset(),
    virtual_text: Mapping[str, str] | None = None,
    front_side: Sequence[RenderRun] = (),
) -> tuple[RenderRun, ...]:
    return render_template_runs(
        parse_template(template),
        fields=fields,
        specials=specials,
        virtual_tokens=virtual_tokens,
        virtual_text=virtual_text,
        front_side=front_side,
    )


def _first_choices(segments: Sequence[TemplateSegment]) -> tuple[TemplateSegment, ...]:
    """FrontSide may repeat the choices marker a template already has."""
    seen = False
    kept: list[TemplateSegment] = []
    for segment in segments:
        if segment.kind == CHOICES_TOKEN:
            if seen:
                continue
            seen = True
        kept.append(segment)
    return tuple(kept)


def build_card_content(
    definition: CardDefinition,
    template: CardTemplate,
    note: Note,
    note_type: NoteType,
    options: Sequence[NoteOption],
    *,
    specials: Mapping[str, str] | None = None,
) -> CardContent:
    fields = note.fields
    kind = str(template.render.get("kind", "basic"))
    answer_mode = template.render.get("answer_mode")
    if kind == "image_occlusion":
        occlusion_field = str(template.render.get("field", "occlusion"))
        image_field = str(template.render.get("image_field", "image"))
        header_field = str(template.render.get("header_field", "header"))
        extra_field = str(template.render.get("extra_field", "back_extra"))
        document = parse_occlusion(fields.get(occlusion_field, ""))
        groups = card_groups(document)
        if document.mode == MODE_HIDE_ALL_REVEAL_ALL:
            target_group = ""
        elif 0 <= definition.ordinal < len(groups):
            target_group = groups[definition.ordinal]
        else:
            target_group = ""
        image = fields.get(image_field, "").strip()
        header = fields.get(header_field, "").strip()
        back_extra = fields.get(extra_field, "").strip()
        answer = header
        if back_extra:
            answer = f"{answer}<br>\n{back_extra}" if answer else back_extra
        occlusion_answer_only = answer
        source = fields.get(SOURCE_FIELD, "").strip()
        if source:
            back_extra = f"{back_extra}\n\n{source}" if back_extra else source
            answer = header
            if back_extra:
                answer = f"{answer}<br>\n{back_extra}" if answer else back_extra
        return CardContent(
            card_id=definition.fsrs_card_id,
            card_definition_id=definition.id,
            note_id=note.id,
            note_type=note_type.key,
            note_type_name=note_type.name,
            template=definition.template_key,
            template_name=template.name,
            ordinal=definition.ordinal,
            question=header,
            answer=answer,
            answer_only=occlusion_answer_only,
            kind="image_occlusion",
            allows_multiple_correct=False,
            css=str(template.render.get("css", "")),
            occlusion=OcclusionContent(
                image=image,
                media_id=first_media_id(image),
                image_alt=image_alt_text(image),
                mode=document.mode,
                target_group=target_group,
                shapes=tuple(
                    OcclusionShapeContent(
                        shape_id=shape.shape_id,
                        group_id=shape.target_group,
                        kind=shape.kind,
                        points=shape.points,
                        text=shape.text,
                        angle=shape.angle,
                        fill=shape.fill,
                        font_size=shape.font_size,
                    )
                    for shape in document.shapes
                ),
                header=header,
                back_extra=back_extra,
                mask_color=document.mask_color,
                mask_opacity=document.mask_opacity,
            ),
        )
    if kind == "cloze":
        cloze_field = str(template.render.get("field", "text"))
        text = fields.get(cloze_field, "")
        question = cloze_question(text, definition.ordinal)
        answer = cloze_answer(text)
        cloze_extra_field = template.render.get("extra_field")
        if isinstance(cloze_extra_field, str) and cloze_extra_field:
            extra = render_template(
                "{{" + cloze_extra_field + "}}", fields
            ).strip()
            if extra:
                # Anki's stock Cloze template appends Back Extra below the
                # revealed text: ``{{cloze:Text}}<br>\n{{Back Extra}}``.
                answer = f"{answer}<br>\n{extra}"
        cloze_answer_only = answer
        source = fields.get(SOURCE_FIELD, "").strip()
        if source:
            answer = f"{answer}\n\n{source}"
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
            answer_only=cloze_answer_only,
            kind="cloze",
            allows_multiple_correct=note_type.allows_multiple_correct,
            css=str(template.render.get("css", "")),
        )

    question_template = str(template.render.get("question", ""))
    answer_template = str(template.render.get("answer", ""))
    option_content: tuple[CardOptionContent, ...] = ()
    front_segments: tuple[TemplateSegment, ...] = ()
    answer_segments: tuple[TemplateSegment, ...] = ()
    typed_answer: str | None = None
    answer_only: str | None = None
    if kind == "multiple_choice":
        option_content = tuple(
            CardOptionContent(
                option_id=option.id,
                text=option.text,
                is_correct=option.is_correct,
            )
            for option in options
        )
    field_based = _field_based_multiple_choice(note_type)
    if field_based:
        front_runs = _render_runs(
            question_template,
            fields,
            specials=specials,
            virtual_tokens=frozenset({CHOICES_TOKEN}),
        )
        front_segments = _segments_from_runs(front_runs)
        has_choices = any(
            segment.kind == CHOICES_TOKEN for segment in front_segments
        )
        if has_choices:
            answer_runs = _render_runs(
                answer_template,
                fields,
                specials=specials,
                virtual_tokens=VIRTUAL_TOKENS,
                front_side=front_runs,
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
            answer_runs = _render_runs(
                answer_template,
                fields,
                specials=specials,
                virtual_text={
                    CHOICES_TOKEN: "",
                    CORRECT_ANSWERS_TOKEN: key,
                },
                front_side=front_runs,
            )
        answer_segments = _first_choices(_segments_from_runs(answer_runs))
        question = segments_text(front_segments).strip()
        answer = segments_text(answer_segments).strip()
    else:
        front_runs = _render_runs(
            question_template,
            fields,
            specials=specials,
        )
        answer_runs = _render_runs(
            answer_template,
            fields,
            specials=specials,
            front_side=front_runs,
        )
        front_segments = _segments_from_runs(front_runs)
        answer_segments = _first_choices(_segments_from_runs(answer_runs))
        question = language_runs_text(front_runs)
        # The stock back ends with an empty source line when the field is
        # blank; presentation should not carry the trailing blank lines.
        answer = language_runs_text(answer_runs).rstrip()
        # The answer without FrontSide or the appended source is the answer a
        # learner types or an export shows; the rendered answer may repeat the
        # question and still ends with the source line. Notes stay in the
        # exported answer but never become the expected typed text.
        answer_only_runs = _render_runs(
            SOURCE_SUFFIX.sub("", answer_template),
            fields,
            specials=specials,
        )
        answer_only = ANSWER_SEPARATOR.sub(
            "", language_runs_text(answer_only_runs)
        ).strip()
        if answer_mode == "typed":
            typed_answer = ANSWER_SEPARATOR.sub(
                "",
                language_runs_text(answer_only_runs, include_notes=False),
            ).strip()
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
    # The review control is per card, not per note type: a multi-capable type
    # may still hold notes with one correct answer, and those use a radio
    # group. Grading keeps using the type-level permission.
    multiple_correct_answers = (
        kind == "multiple_choice"
        and note_type.allows_multiple_correct
        and sum(1 for option in options if option.is_correct) > 1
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
        typed_answer=typed_answer,
        answer_only=answer_only,
        allows_multiple_correct=note_type.allows_multiple_correct,
        multiple_correct_answers=multiple_correct_answers,
        css=str(template.render.get("css", "")),
        front_segments=front_segments,
        answer_segments=answer_segments,
    )
