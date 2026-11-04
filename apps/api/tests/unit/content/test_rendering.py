"""Rendering helpers: field tokens, virtual markers, and cloze text."""

from __future__ import annotations

from types import SimpleNamespace

from fsrs_cards_api.modules.content.rendering import (
    cloze_answer,
    cloze_question,
    format_answer_key,
    format_correct_answers,
    render_template,
    render_template_segments,
)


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
    assert format_correct_answers(["b", "e"]) == "b) and e)"
    assert format_correct_answers(["a", "b", "e"]) == "a), b) and e)"


def test_answer_key_uses_authored_order_and_local_letters() -> None:
    options = [
        SimpleNamespace(text="one", is_correct=True),
        SimpleNamespace(text="two", is_correct=False),
        SimpleNamespace(text="other", is_correct=True),
    ]

    assert format_answer_key(options) == (
        "Correct answer(s):\n"
        "a) one\n"
        "b) other"
    )


def test_cloze_hints_show_on_the_question_and_not_in_the_answer() -> None:
    text = "The {{c1::capital::city}} is Paris"

    assert cloze_question(text, 1) == "The [city] is Paris"
    assert cloze_answer(text) == "The capital is Paris"
