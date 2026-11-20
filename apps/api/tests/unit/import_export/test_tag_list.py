"""The shared comma tag-list grammar.

The frontend mirror (apps/workbench/src/tags/tagList.ts) keeps a matching case
table; change both when the grammar changes.
"""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.import_export.tag_list import (
    format_tag_list,
    parse_tag_list,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("", ()),
        ("   ", ()),
        ("a", ("a",)),
        ("  a  ", ("a",)),
        ("a, b, c", ("a", "b", "c")),
        ("a,b", ("a", "b")),
        ("a,,b", ("a", "b")),
        (",a,", ("a",)),
        ('a, "b,c", d', ("a", "b,c", "d")),
        ('a, "d""e"', ("a", 'd"e')),
        ('"a,b"', ("a,b",)),
        ('"b"x', ("bx",)),
        ('a, "unterminated', ("a", "unterminated")),
        ("n::ested", ("n::ested",)),
        ('"a|b"', ("a|b",)),
        ('"a\tb"', ("a\tb",)),
        ("a,\tb", ("a", "b")),
    ],
)
def test_parse_tag_list(raw: str, expected: tuple[str, ...]) -> None:
    assert parse_tag_list(raw) == expected


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ((), ""),
        (("a",), "a"),
        (("a", "b"), "a, b"),
        (("a", "b,c"), 'a, "b,c"'),
        (("a", 'd"e'), 'a, "d""e"'),
        (("n::ested",), "n::ested"),
        (("a|b",), "a|b"),
        (("", "  ", "a"), "a"),
    ],
)
def test_format_tag_list(tags: tuple[str, ...], expected: str) -> None:
    assert format_tag_list(tags) == expected


@pytest.mark.parametrize(
    "tags",
    [
        ("a",),
        ("a", "b,c"),
        ("a", 'say "hi"'),
        ("a", "both, and \"quoted\""),
        ("medicine::cardiology", "high yield, boards"),
        ("a|b", "c\td"),
    ],
)
def test_format_parse_round_trip(tags: tuple[str, ...]) -> None:
    assert parse_tag_list(format_tag_list(tags)) == tags
