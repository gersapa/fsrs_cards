"""Per-deck daily-limit resolution precedence."""

from __future__ import annotations

from datetime import date
from uuid import uuid4

from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.daily_limits import (
    DeckDailyLimits,
    resolve_deck_daily_limits,
    resolve_limit,
)


def _limits(
    *,
    today_new: int | None = None,
    today_reviews: int | None = None,
    deck_new: int | None = None,
    deck_reviews: int | None = None,
) -> DeckDailyLimits:
    return resolve_deck_daily_limits(
        deck_id=uuid4(),
        study_day=StudyDay(date(2026, 11, 24)),
        preset_new_per_day=20,
        preset_reviews_per_day=200,
        deck_new_per_day=deck_new,
        deck_reviews_per_day=deck_reviews,
        today_new_per_day=today_new,
        today_reviews_per_day=today_reviews,
    )


def test_resolve_limit_prefers_today_then_deck_then_preset() -> None:
    assert resolve_limit(5, 10, 20) == (5, "today")
    assert resolve_limit(None, 10, 20) == (10, "deck")
    assert resolve_limit(None, None, 20) == (20, "preset")
    assert resolve_limit(0, 10, 20) == (0, "today")


def test_fields_resolve_independently() -> None:
    limits = _limits(today_new=3, deck_reviews=50)
    assert limits.new_per_day == 3
    assert limits.new_source == "today"
    assert limits.reviews_per_day == 50
    assert limits.reviews_source == "deck"


def test_preset_fallback_keeps_raw_scopes() -> None:
    limits = _limits()
    assert limits.new_per_day == 20
    assert limits.reviews_per_day == 200
    assert limits.new_source == "preset"
    assert limits.reviews_source == "preset"
    assert limits.today_new_per_day is None
    assert limits.deck_new_per_day is None
    assert limits.preset_new_per_day == 20
