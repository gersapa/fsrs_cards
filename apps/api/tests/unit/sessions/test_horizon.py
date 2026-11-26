"""Ahead horizon and ordering tests (ADR 0016)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

import pytest
from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, PresetId, UserId

from fsrs_cards_api.modules.sessions.errors import InvalidScope
from fsrs_cards_api.modules.sessions.horizon import (
    ahead_eligible,
    local_day_end,
    order_ahead,
)
from fsrs_cards_api.modules.sessions.models import QueueCandidate, SessionSettings

USER = UserId(UUID(int=1))
PRESET = PresetId(UUID(int=2))


def _review_card(index: int, due: datetime, *, state: State = State.REVIEW) -> Card:
    return Card(
        id=CardId(UUID(int=100 + index)),
        user_id=USER,
        preset_id=PRESET,
        state=state,
        step=0 if state is State.LEARNING else None,
        stability=10.0,
        difficulty=5.0,
        due=due,
        last_review=due - timedelta(days=10),
        created_at=due - timedelta(days=20),
        updated_at=due - timedelta(days=10),
        reps=5,
    )


def test_local_day_end_is_independent_of_day_start_and_handles_dst() -> None:
    utc = ZoneInfo("UTC")
    start = datetime(2026, 10, 30, 12, 0, tzinfo=UTC)
    assert local_day_end(start, 1, utc) == datetime(2026, 11, 1, 0, 0, tzinfo=UTC)

    new_york = ZoneInfo("America/New_York")
    spring = datetime(2026, 3, 7, 17, 0, tzinfo=UTC)  # Mar 7 noon EST
    assert local_day_end(spring, 1, new_york) == datetime(
        2026,
        3,
        9,
        4,
        0,
        tzinfo=UTC,
    )

    lord_howe = ZoneInfo("Australia/Lord_Howe")
    # Lord Howe shifts from +10:30 to +11:00 on 2026-10-04.
    before = datetime(2026, 10, 3, 12, 0, tzinfo=UTC)
    assert local_day_end(before, 1, lord_howe) == datetime(
        2026,
        10,
        4,
        13,
        0,
        tzinfo=UTC,
    )

    kathmandu = ZoneInfo("Asia/Kathmandu")
    assert local_day_end(start, 1, kathmandu) == datetime(
        2026,
        10,
        31,
        18,
        15,
        tzinfo=UTC,
    )


def test_local_day_end_requires_a_positive_horizon() -> None:
    with pytest.raises(InvalidScope):
        local_day_end(datetime.now(UTC), 0, ZoneInfo("UTC"))


def test_ahead_eligibility() -> None:
    now = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
    end = now + timedelta(days=2)
    assert ahead_eligible(_review_card(1, now + timedelta(hours=1)), now, end)
    assert not ahead_eligible(_review_card(2, now - timedelta(hours=1)), now, end)
    assert not ahead_eligible(_review_card(3, now), now, end)
    assert not ahead_eligible(
        _review_card(4, now + timedelta(days=3)),
        now,
        end,
    )
    assert not ahead_eligible(
        _review_card(5, now + timedelta(hours=1), state=State.LEARNING),
        now,
        end,
    )


def test_ahead_order_is_earliest_day_then_effective_importance() -> None:
    now = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
    day_one_low = _review_card(1, now + timedelta(hours=2))
    day_one_high = _review_card(2, now + timedelta(hours=3))
    day_two = _review_card(3, now + timedelta(days=1, hours=1))
    candidates = [
        QueueCandidate(day_two, "review", 2),
        QueueCandidate(day_one_low, "review", 3),
        QueueCandidate(day_one_high, "review", 1),
    ]
    ordered = order_ahead(
        candidates,
        SessionSettings(randomization_mode="off"),
        seed=7,
        tz=ZoneInfo("UTC"),
    )
    assert [item.card.id.int for item in ordered] == [102, 101, 103]


def test_ahead_randomization_stays_within_due_days() -> None:
    now = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
    candidates = [
        QueueCandidate(
            _review_card(index, now + timedelta(hours=index % 3)),
            "review",
            (index % 3) + 1,
        )
        for index in range(1, 10)
    ]
    settings = SessionSettings(randomization_mode="within_band")
    first = order_ahead(candidates, settings, seed=21, tz=ZoneInfo("UTC"))
    second = order_ahead(candidates, settings, seed=21, tz=ZoneInfo("UTC"))
    assert [item.card.id for item in first] == [item.card.id for item in second]
    assert {item.card.id for item in first} == {item.card.id for item in candidates}
    days = [item.card.due.date() for item in first]
    assert days == sorted(days)
