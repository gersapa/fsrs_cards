"""Content-side media usage projections."""

from __future__ import annotations

from fsrs_cards_api.modules.content.media_usage import (
    TITLE_MAX_LENGTH,
    UNTITLED_NOTE,
    note_title,
    note_title_from_fields,
)


def test_note_title_prefers_sort_text_then_answer_text() -> None:
    assert note_title("Spanish verbs", "ser = to be") == "Spanish verbs"
    assert note_title("", "ser = to be") == "ser = to be"
    assert note_title("   ", "") == UNTITLED_NOTE


def test_note_title_collapses_whitespace_and_truncates() -> None:
    assert note_title("  a\n  b\tc  ", "") == "a b c"
    long = "x" * (TITLE_MAX_LENGTH + 10)
    title = note_title(long, "")
    assert len(title) == TITLE_MAX_LENGTH
    assert title.endswith("…")


def test_note_title_prefers_raw_field_text() -> None:
    fields = {
        "schema_version": 1,
        "values": {"front": "Spanish verbs", "back": "ser = to be"},
    }
    assert note_title_from_fields(fields, "spanish verbs", "ser = to be") == (
        "Spanish verbs"
    )
    assert note_title_from_fields({}, "", "") == UNTITLED_NOTE
