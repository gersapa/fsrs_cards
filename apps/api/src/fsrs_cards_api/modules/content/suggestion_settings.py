"""Per-user Fast Add suggestion settings and their bounds.

The values are app-owned preferences, not ``fsrs_core`` settings. A missing
row means "use the defaults"; the settings API exposes the effective values and
the retrieval service applies them server-side.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from .errors import InvalidSettings

DEFAULT_MAX_TAGS = 7
MIN_MAX_TAGS = 4
MAX_MAX_TAGS = 10

DEFAULT_MAX_DECKS = 4
MIN_MAX_DECKS = 2
MAX_MAX_DECKS = 8

DEFAULT_TAG_MIN_SIMILARITY = 0.30
DEFAULT_DECK_MIN_SIMILARITY = 0.30
MIN_SIMILARITY = 0.20
MAX_SIMILARITY = 1.00


@dataclass(frozen=True, slots=True)
class SuggestionSettings:
    max_tags: int
    tag_min_similarity: float
    max_decks: int
    deck_min_similarity: float


@dataclass(frozen=True, slots=True)
class SuggestionSettingsPatch:
    max_tags: int | None = None
    tag_min_similarity: float | None = None
    max_decks: int | None = None
    deck_min_similarity: float | None = None


DEFAULT_SUGGESTION_SETTINGS = SuggestionSettings(
    max_tags=DEFAULT_MAX_TAGS,
    tag_min_similarity=DEFAULT_TAG_MIN_SIMILARITY,
    max_decks=DEFAULT_MAX_DECKS,
    deck_min_similarity=DEFAULT_DECK_MIN_SIMILARITY,
)


def validate_suggestion_settings(settings: SuggestionSettings) -> None:
    if not MIN_MAX_TAGS <= settings.max_tags <= MAX_MAX_TAGS:
        raise InvalidSettings(
            f"max_tags must be between {MIN_MAX_TAGS} and {MAX_MAX_TAGS}"
        )
    if not MIN_MAX_DECKS <= settings.max_decks <= MAX_MAX_DECKS:
        raise InvalidSettings(
            f"max_decks must be between {MIN_MAX_DECKS} and {MAX_MAX_DECKS}"
        )
    for name, value in (
        ("tag_min_similarity", settings.tag_min_similarity),
        ("deck_min_similarity", settings.deck_min_similarity),
    ):
        if not MIN_SIMILARITY <= value <= MAX_SIMILARITY:
            raise InvalidSettings(
                f"{name} must be between {MIN_SIMILARITY} and {MAX_SIMILARITY}"
            )


def merge_suggestion_settings(
    base: SuggestionSettings,
    patch: SuggestionSettingsPatch,
) -> SuggestionSettings:
    merged = replace(
        base,
        max_tags=base.max_tags if patch.max_tags is None else patch.max_tags,
        tag_min_similarity=(
            base.tag_min_similarity
            if patch.tag_min_similarity is None
            else patch.tag_min_similarity
        ),
        max_decks=base.max_decks if patch.max_decks is None else patch.max_decks,
        deck_min_similarity=(
            base.deck_min_similarity
            if patch.deck_min_similarity is None
            else patch.deck_min_similarity
        ),
    )
    validate_suggestion_settings(merged)
    return merged
