"""Media tag suggestion option normalization."""

from __future__ import annotations

from fsrs_cards_api.modules.media.tag_suggestions import (
    MediaTagSuggestionOptions,
)


def test_defaults_match_the_existing_behavior() -> None:
    options = MediaTagSuggestionOptions()
    assert options.normalized() == MediaTagSuggestionOptions(
        limit=8,
        semantic=True,
        semantic_min_score=0.30,
        semantic_limit=2,
        note_limit=5,
    )


def test_options_clamp_unsafe_values() -> None:
    normalized = MediaTagSuggestionOptions(
        limit=99,
        semantic_min_score=3.0,
        semantic_limit=99,
        note_limit=0,
    ).normalized()
    assert normalized.limit == 20
    assert normalized.semantic_min_score == 1.0
    assert normalized.semantic_limit == 5
    assert normalized.note_limit == 1

    lower = MediaTagSuggestionOptions(
        limit=0,
        semantic_min_score=-1.0,
        semantic_limit=-2,
        note_limit=99,
    ).normalized()
    assert lower.limit == 1
    assert lower.semantic_min_score == 0.0
    assert lower.semantic_limit == 0
    assert lower.note_limit == 10
