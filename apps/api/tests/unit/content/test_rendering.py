"""Rendering helpers: field tokens, virtual markers, and cloze text."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.modules.content.models import (
    CardDefinition,
    CardTemplate,
    Note,
    NoteType,
    NoteTypeField,
)
from fsrs_cards_api.modules.content.rendering import (
    _answer_key_separator,
    build_card_content,
    cloze_answer,
    cloze_question,
    format_answer_key,
    format_correct_answers,
    render_template,
    render_template_segments,
)


def _note_content(
    answer_template: str,
    fields: dict[str, str],
    *,
    answer_mode: str | None = None,
):
    """A minimal custom note type whose forward template is under test."""
    now = datetime.now(UTC)
    template = CardTemplate(
        id=uuid4(),
        key="forward",
        name="Forward",
        ordinal=0,
        render={
            "kind": "basic",
            "question": "{{front}}",
            "answer": answer_template,
            **({"answer_mode": answer_mode} if answer_mode else {}),
        },
    )
    note_type = NoteType(
        id=uuid4(),
        user_id=None,
        key="custom",
        name="Custom",
        schema_version=1,
        fields=(
            NoteTypeField("front", "text", True, 0),
            NoteTypeField("User Note", "text", False, 1),
            NoteTypeField("AI Note", "text", False, 2),
        ),
        templates=(template,),
    )
    note = Note(
        id=uuid4(),
        guid="guid",
        user_id=UserId(uuid4()),
        note_type_id=note_type.id,
        note_type_key=note_type.key,
        deck_id=uuid4(),
        fields=fields,
        content_hash="hash",
        revision=1,
        created_at=now,
        updated_at=now,
    )
    definition = CardDefinition(
        id=uuid4(),
        user_id=note.user_id,
        note_id=note.id,
        template_id=template.id,
        template_key=template.key,
        fsrs_card_id=CardId(uuid4()),
        ordinal=0,
        created_at=now,
        updated_at=now,
    )
    return build_card_content(definition, template, note, note_type, ())


def test_render_marks_non_empty_note_fields_and_omits_blank_ones() -> None:
    content = _note_content(
        "{{front}}\n{{User Note}}\n{{AI Note}}",
        {"front": "Q", "User Note": "mine", "AI Note": ""},
    )

    assert [(segment.kind, segment.text) for segment in content.answer_segments] == [
        ("text", "Q\n"),
        ("user_note", "mine"),
        ("text", "\n"),
    ]
    assert "mine" in content.answer


def test_typed_answer_excludes_notes_but_export_keeps_them() -> None:
    content = _note_content(
        "{{front}}\n{{User Note}}",
        {"front": "A", "User Note": "keep in export"},
        answer_mode="typed",
    )

    assert content.typed_answer == "A"
    assert content.answer_only == "A\nkeep in export"
    assert "keep in export" in content.answer


def test_field_tokens_accept_spaces_and_hyphens() -> None:
    fields = {"My Field": "A", "front-back": "B", "front": "C"}

    assert render_template("{{My Field}}/{{front-back}}/{{front}}", fields) == "A/B/C"


def test_unknown_field_tokens_render_empty() -> None:
    assert render_template("{{missing}}", {"front": "A"}) == ""


def test_template_segments_split_text_and_virtual_markers() -> None:
    fields = {"front": "Which is prime?"}

    segments = render_template_segments(
        "{{front}}\n{{ choices }}\n",
        fields,
        virtual_tokens=frozenset({"choices", "correct_answers"}),
    )

    assert [(segment.kind, segment.text) for segment in segments] == [
        ("text", "Which is prime?\n"),
        ("choices", ""),
        ("text", "\n"),
    ]


def test_field_values_are_never_rescanned_for_tokens() -> None:
    fields = {"front": "Ask {{choices}}", "back": "Answer"}

    segments = render_template_segments(
        "{{front}}\n{{back}}",
        fields,
        virtual_tokens=frozenset({"choices"}),
    )

    assert [(segment.kind, segment.text) for segment in segments] == [
        ("text", "Ask {{choices}}\nAnswer"),
    ]


def test_correct_answers_letters_use_parentheses() -> None:
    assert format_correct_answers(["a"]) == "a)"
    assert format_correct_answers(["b", "e"]) == "b), e)"
    assert format_correct_answers(["a", "b", "e"]) == "a), b), e)"


def test_answer_key_uses_authored_order_and_local_letters() -> None:
    options = [
        SimpleNamespace(text="one", is_correct=True),
        SimpleNamespace(text="two", is_correct=False),
        SimpleNamespace(text="other", is_correct=True),
    ]

    assert format_answer_key(options) == "a) one\nb) other"


def test_virtual_text_replaces_a_token_without_a_marker() -> None:
    segments = render_template_segments(
        "Correct answer(s): {{correct_answers}}\n{{explanation}}",
        {"explanation": ""},
        virtual_tokens=frozenset({"choices", "correct_answers"}),
        virtual_text={"correct_answers": "\na) Paris"},
    )

    assert [(segment.kind, segment.text) for segment in segments] == [
        ("text", "Correct answer(s): \na) Paris\n"),
    ]


def test_answer_key_starts_a_new_line_after_an_inline_label() -> None:
    assert (
        _answer_key_separator(
            "{{front}}\nCorrect answer(s): {{correct_answers}}",
            "correct_answers",
        )
        == "\n"
    )
    assert (
        _answer_key_separator(
            "{{front}}\nCorrect answer(s):\n{{correct_answers}}",
            "correct_answers",
        )
        == ""
    )
    assert _answer_key_separator("{{front}}", "correct_answers") == ""


def test_cloze_hints_show_on_the_question_and_not_in_the_answer() -> None:
    text = "The {{c1::capital::city}} is Paris"

    assert cloze_question(text, 1) == "The [city] is Paris"
    assert cloze_answer(text) == "The capital is Paris"
