"""Pure search-projection derivation."""

from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

from fsrs_cards_api.modules.content.search_projection import (
    DELIMITER,
    FieldSpec,
    deck_paths,
    project_note,
    project_tags,
)


def test_projection_folds_records_excluded_fields_and_selects_sort_keys() -> None:
    projection = project_note(
        {"Front": "Straße", "Back": "Street", "Extra": "hidden"},
        (
            FieldSpec("Front", 0),
            FieldSpec("Back", 1),
            FieldSpec("Extra", 2, exclude_from_search=True),
        ),
        sort_field_ordinal=0,
    )

    assert projection.search_text_raw == (
        f"{DELIMITER}Straße{DELIMITER}Street{DELIMITER}"
    )
    assert projection.search_text_fold == (
        f"{DELIMITER}strasse{DELIMITER}street{DELIMITER}"
    )
    assert projection.has_searchable_fields is True
    assert projection.sort_text == "strasse"
    assert projection.answer_text == "street"
    assert [(row.field_name, row.searchable) for row in projection.fields] == [
        ("Front", True),
        ("Back", True),
        ("Extra", False),
    ]
    assert projection.fields[2].field_fold == "hidden"


def test_projection_escapes_the_delimiter_so_matches_cannot_span_fields() -> None:
    projection = project_note(
        {"front": f"left{DELIMITER}right", "back": "tail"},
        (FieldSpec("front", 0), FieldSpec("back", 1)),
        sort_field_ordinal=0,
    )

    assert projection.search_text_raw == (
        f"{DELIMITER}left{DELIMITER}{DELIMITER}right{DELIMITER}tail"
        f"{DELIMITER}"
    )


def test_projection_handles_missing_and_empty_fields() -> None:
    projection = project_note(
        {"front": ""},
        (FieldSpec("front", 0), FieldSpec("back", 1)),
        sort_field_ordinal=1,
    )

    assert projection.search_text_raw == ""
    assert projection.search_text_fold == ""
    assert projection.fields == ()
    assert projection.sort_text == ""
    assert projection.answer_text == ""  # first non-sort field is empty/missing


def test_projection_without_searchable_fields() -> None:
    projection = project_note(
        {"hidden": "value"},
        (FieldSpec("hidden", 0, exclude_from_search=True),),
        sort_field_ordinal=0,
    )

    assert projection.has_searchable_fields is False
    assert projection.search_text_raw == ""
    assert projection.sort_text == "value"


def test_project_tags_uses_code_point_order() -> None:
    assert project_tags(["beta", "alpha", "zeta"]) == "alpha, beta, zeta"


def test_deck_paths_resolve_nested_and_cycles_safely() -> None:
    root = uuid4()
    child = uuid4()
    grandchild = uuid4()
    orphan = uuid4()
    decks = [
        SimpleNamespace(id=root, parent_id=None, name="Root"),
        SimpleNamespace(id=child, parent_id=root, name="Child"),
        SimpleNamespace(id=grandchild, parent_id=child, name="Leaf"),
        SimpleNamespace(id=orphan, parent_id=uuid4(), name="Orphan"),
    ]

    paths = deck_paths(decks)

    assert paths[root] == "Root"
    assert paths[child] == "Root::Child"
    assert paths[grandchild] == "Root::Child::Leaf"
    assert paths[orphan] == "Orphan"
