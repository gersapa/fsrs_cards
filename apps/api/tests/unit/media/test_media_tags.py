"""Canonical media tag normalization."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.media.errors import InvalidMediaTag
from fsrs_cards_api.modules.media.tags import (
    MAX_MEDIA_TAGS,
    canonical_tag,
    normalize_tags,
)


def test_canonicalizes_unicode_whitespace_and_case() -> None:
    assert canonical_tag("  Heart   Chambers  ") == "heart chambers"
    assert canonical_tag("STRASSE") == "strasse"
    # casefold expands the sharp s; the length limit applies afterwards.
    assert len(canonical_tag("ß" * 32)) == 64
    with pytest.raises(InvalidMediaTag):
        canonical_tag("ß" * 33)


def test_normalizes_deduplicates_and_sorts() -> None:
    assert normalize_tags(["  Heart ", "heart", "", "Anatomy"]) == (
        "anatomy",
        "heart",
    )


def test_rejects_empty_control_and_overlong_tags() -> None:
    with pytest.raises(InvalidMediaTag):
        canonical_tag("   ")
    with pytest.raises(InvalidMediaTag):
        canonical_tag("line\nbreak")
    with pytest.raises(InvalidMediaTag):
        canonical_tag("x" * 65)


def test_rejects_more_than_the_per_item_cap() -> None:
    with pytest.raises(InvalidMediaTag):
        normalize_tags([f"tag-{index}" for index in range(MAX_MEDIA_TAGS + 1)])
