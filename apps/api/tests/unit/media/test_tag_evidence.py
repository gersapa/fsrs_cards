"""Pure precedence tests for media-tag suggestions."""

from __future__ import annotations

from fsrs_cards_api.modules.media.models import MediaTagSuggestion
from fsrs_cards_api.modules.media.tag_evidence import suggest_media_tags
from fsrs_cards_api.shared.media_references import MediaMention


def _counts(*tags: str) -> dict[str, int]:
    return {tag: 1 for tag in tags}


def _tags(items: tuple[MediaTagSuggestion, ...]) -> list[str]:
    return [item.tag for item in items]


def test_named_and_curated_evidence_beat_semantic_noise() -> None:
    suggestions = suggest_media_tags(
        title="heart_chambers.png",
        mentions=[MediaMention(kind="alt", text="cardiac anatomy diagram")],
        note_tags=["physiology"],
        cooccurrence={"ventricle": 1},
        candidate_counts=_counts(
            "heart chambers",
            "cardiac",
            "physiology",
            "ventricle",
            "random",
        ),
        semantic={
            "random": (0.95, 3),
            "ventricle": (0.9, 3),
        },
        semantic_media_count=3,
    )

    assert _tags(suggestions) == [
        "cardiac",
        "heart chambers",
        "physiology",
        "ventricle",
        "random",
    ]
    by_tag = {item.tag: item for item in suggestions}
    assert by_tag["cardiac"].tier == "named"
    assert by_tag["cardiac"].reason == "alt"
    assert by_tag["heart chambers"].tier == "named"
    assert by_tag["heart chambers"].reason == "title"
    assert by_tag["physiology"].tier == "curated"
    assert by_tag["physiology"].reason == "note_tag"
    assert by_tag["ventricle"].tier == "cooccurrence"
    assert by_tag["random"].tier == "semantic"


def test_semantic_is_capped_and_cannot_fill_more_than_two_slots() -> None:
    suggestions = suggest_media_tags(
        title="unrelated.png",
        mentions=[],
        note_tags=[],
        cooccurrence={},
        candidate_counts=_counts("alpha", "beta", "gamma", "delta"),
        semantic={
            "alpha": (0.6, 3),
            "beta": (0.5, 3),
            "gamma": (0.4, 3),
            "delta": (0.05, 3),
        },
        semantic_media_count=4,
        limit=8,
    )

    assert _tags(suggestions) == ["alpha", "beta"]
    assert all(item.tier == "semantic" for item in suggestions)
    assert all(item.reason == "similar_notes" for item in suggestions)


def test_semantic_needs_support_unless_the_related_set_is_tiny() -> None:
    one = {"alpha": (0.8, 1)}
    assert (
        suggest_media_tags(
            title="",
            mentions=[],
            note_tags=[],
            cooccurrence={},
            candidate_counts=_counts("alpha"),
            semantic=one,
            semantic_media_count=4,
        )
        == ()
    )
    assert _tags(
        suggest_media_tags(
            title="",
            mentions=[],
            note_tags=[],
            cooccurrence={},
            candidate_counts=_counts("alpha"),
            semantic=one,
            semantic_media_count=2,
        )
    ) == ["alpha"]


def test_popularity_never_creates_a_suggestion() -> None:
    suggestions = suggest_media_tags(
        title="",
        mentions=[],
        note_tags=[],
        cooccurrence={},
        candidate_counts={"popular": 100, "less-popular": 2},
    )
    assert suggestions == ()


def test_excluded_tags_are_never_suggested() -> None:
    suggestions = suggest_media_tags(
        title="heart",
        mentions=[],
        note_tags=[],
        cooccurrence={},
        candidate_counts=_counts("heart", "anatomy"),
        excluded={"heart"},
    )
    assert _tags(suggestions) == []


def test_support_and_popularity_order_ties() -> None:
    suggestions = suggest_media_tags(
        title="",
        mentions=[],
        note_tags=[],
        cooccurrence={"two": 2, "one": 1, "popular-one": 1},
        candidate_counts={"two": 1, "one": 1, "popular-one": 9},
    )
    assert _tags(suggestions) == ["two", "popular-one", "one"]


def test_semantic_limit_can_be_reduced_or_disabled() -> None:
    semantic = {
        "alpha": (0.6, 3),
        "beta": (0.5, 3),
    }
    one = suggest_media_tags(
        title="",
        mentions=[],
        note_tags=[],
        cooccurrence={},
        candidate_counts=_counts("alpha", "beta"),
        semantic=semantic,
        semantic_media_count=4,
        semantic_limit=1,
    )
    assert _tags(one) == ["alpha"]

    none = suggest_media_tags(
        title="",
        mentions=[],
        note_tags=[],
        cooccurrence={},
        candidate_counts=_counts("alpha", "beta"),
        semantic=semantic,
        semantic_media_count=4,
        semantic_limit=0,
    )
    assert none == ()
