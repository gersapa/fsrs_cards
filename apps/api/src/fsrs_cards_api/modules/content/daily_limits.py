"""Per-deck daily-limit resolution.

A deck's effective new/review allowances resolve per field, in this order:

1. today-only override for the stored study day,
2. persistent deck override,
3. the deck's preset limit.

The resolver intentionally does not walk deck ancestors: a deck's limit applies
to cards directly in that deck, and subdecks use their own limits.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Literal
from uuid import UUID

from fsrs_core.kernel.study_day import StudyDay

if TYPE_CHECKING:
    from fsrs_core.domain.preset import SchedulingPreset

    from .models import Deck

LimitSource = Literal["today", "deck", "preset"]


@dataclass(frozen=True, slots=True)
class DeckTodayLimits:
    """One stored today-only row for a deck and study day."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int | None
    reviews_per_day: int | None
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DeckDailyLimits:
    """Effective limits and the raw values they resolve from."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int
    reviews_per_day: int
    new_source: LimitSource
    reviews_source: LimitSource
    today_new_per_day: int | None
    today_reviews_per_day: int | None
    deck_new_per_day: int | None
    deck_reviews_per_day: int | None
    preset_new_per_day: int
    preset_reviews_per_day: int


@dataclass(frozen=True, slots=True)
class DailyLimitClaim:
    """The deck scope a single review submission claims against."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int
    reviews_per_day: int


def resolve_limit(
    today: int | None,
    deck: int | None,
    preset: int,
) -> tuple[int, LimitSource]:
    """Resolve one new/review field with the documented precedence."""

    if today is not None:
        return today, "today"
    if deck is not None:
        return deck, "deck"
    return preset, "preset"


def resolve_deck_daily_limits(
    *,
    deck_id: UUID,
    study_day: StudyDay,
    preset_new_per_day: int,
    preset_reviews_per_day: int,
    deck_new_per_day: int | None,
    deck_reviews_per_day: int | None,
    today_new_per_day: int | None,
    today_reviews_per_day: int | None,
) -> DeckDailyLimits:
    new_limit, new_source = resolve_limit(
        today_new_per_day,
        deck_new_per_day,
        preset_new_per_day,
    )
    review_limit, review_source = resolve_limit(
        today_reviews_per_day,
        deck_reviews_per_day,
        preset_reviews_per_day,
    )
    return DeckDailyLimits(
        deck_id=deck_id,
        study_day=study_day,
        new_per_day=new_limit,
        reviews_per_day=review_limit,
        new_source=new_source,
        reviews_source=review_source,
        today_new_per_day=today_new_per_day,
        today_reviews_per_day=today_reviews_per_day,
        deck_new_per_day=deck_new_per_day,
        deck_reviews_per_day=deck_reviews_per_day,
        preset_new_per_day=preset_new_per_day,
        preset_reviews_per_day=preset_reviews_per_day,
    )


def resolve_deck_limits(
    decks: Sequence[Deck],
    presets: Mapping[UUID, SchedulingPreset],
    today: Mapping[UUID, DeckTodayLimits],
    study_day: StudyDay,
) -> dict[UUID, DeckDailyLimits]:
    """Resolve the effective limits for every deck from already-loaded rows."""
    resolved: dict[UUID, DeckDailyLimits] = {}
    for deck in decks:
        preset = presets.get(deck.preset_id)
        if preset is None:
            continue
        today_row = today.get(deck.id)
        resolved[deck.id] = resolve_deck_daily_limits(
            deck_id=deck.id,
            study_day=study_day,
            preset_new_per_day=preset.limits.new_per_day,
            preset_reviews_per_day=preset.limits.reviews_per_day,
            deck_new_per_day=deck.new_per_day,
            deck_reviews_per_day=deck.reviews_per_day,
            today_new_per_day=(
                today_row.new_per_day if today_row is not None else None
            ),
            today_reviews_per_day=(
                today_row.reviews_per_day if today_row is not None else None
            ),
        )
    return resolved
