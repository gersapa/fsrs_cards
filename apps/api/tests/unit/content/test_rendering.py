"""Rendering helpers: field tokens and cloze text."""

from __future__ import annotations

from fsrs_cards_api.modules.content.rendering import (
    cloze_answer,
    cloze_question,
    render_template,
)


def test_field_tokens_accept_spaces_and_hyphens() -> None:
    fields = {"My Field": "A", "front-back": "B", "front": "C"}

    assert render_template("{{My Field}}/{{front-back}}/{{front}}", fields) == "A/B/C"


def test_unknown_field_tokens_render_empty() -> None:
    assert render_template("{{missing}}", {"front": "A"}) == ""


def test_cloze_hints_show_on_the_question_and_not_in_the_answer() -> None:
    text = "The {{c1::capital::city}} is Paris"

    assert cloze_question(text, 1) == "The [city] is Paris"
    assert cloze_answer(text) == "The capital is Paris"
