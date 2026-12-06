"""Field-name detection for user-note and AI-note presentation."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.content.note_fields import (
    AI_NOTE_KIND,
    USER_NOTE_KIND,
    normalize_note_field_name,
    note_field_kind,
    note_field_role,
)


@pytest.mark.parametrize(
    ("name", "role"),
    [
        ("User Note", "user"),
        ("user_note", "user"),
        ("user-notes", "user"),
        ("USER  NOTES", "user"),
        ("AI Note", "ai"),
        ("ai_note", "ai"),
        ("agent_notes", "ai"),
        ("Agent-Note", "ai"),
        ("ＡＩ　Ｎｏｔｅ", "ai"),
    ],
)
def test_note_field_roles_accept_the_known_aliases(name: str, role: str) -> None:
    assert note_field_role(name) == role


@pytest.mark.parametrize(
    "name",
    ["Note", "notes", "front", "back", "explanation", "User Notes 2", "AINote"],
)
def test_note_field_roles_reject_other_names(name: str) -> None:
    assert note_field_role(name) is None


def test_normalization_folds_separators_and_spacing() -> None:
    assert normalize_note_field_name("  Agent__Notes ") == "agent notes"


def test_kind_matches_role() -> None:
    assert note_field_kind("User Note") == USER_NOTE_KIND
    assert note_field_kind("agent_notes") == AI_NOTE_KIND
    assert note_field_kind("front") is None
