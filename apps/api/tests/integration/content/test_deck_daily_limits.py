"""Persistent deck limits and today-only overrides."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.errors import InvalidDeck
from fsrs_cards_api.modules.content.service import ContentService

DAY_ONE = datetime(2026, 11, 24, 12, tzinfo=UTC)
DAY_TWO = datetime(2026, 11, 25, 12, tzinfo=UTC)
STUDY_DAY_ONE = StudyDay(date(2026, 11, 24))
STUDY_DAY_TWO = StudyDay(date(2026, 11, 25))


def _default_deck_id(content: ContentService, user: UserId):
    return content.list_decks(user)[0].id


def test_persistent_deck_override_is_per_field_and_clearable(
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _default_deck_id(content, user)
    preset_limits = content.list_presets(user)[0].limits

    updated = content.update_deck(
        user,
        deck_id,
        new_per_day=5,
        change_new_per_day=True,
    )
    assert updated.new_per_day == 5
    assert updated.reviews_per_day is None

    limits = content.deck_daily_limits(user, (deck_id,), STUDY_DAY_ONE)[deck_id]
    assert limits.new_per_day == 5
    assert limits.new_source == "deck"
    assert limits.reviews_per_day == preset_limits.reviews_per_day
    assert limits.reviews_source == "preset"

    cleared = content.update_deck(
        user,
        deck_id,
        new_per_day=None,
        change_new_per_day=True,
    )
    assert cleared.new_per_day is None
    limits = content.deck_daily_limits(user, (deck_id,), STUDY_DAY_ONE)[deck_id]
    assert limits.new_source == "preset"

    with pytest.raises(InvalidDeck):
        content.update_deck(
            user,
            deck_id,
            new_per_day=-1,
            change_new_per_day=True,
        )


def test_today_override_applies_only_to_its_study_day(
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _default_deck_id(content, user)

    limits = content.set_deck_today_limits(
        user,
        deck_id,
        new_per_day=2,
        reviews_per_day=None,
        at=DAY_ONE,
    )
    assert limits.today_new_per_day == 2
    assert limits.new_source == "today"
    assert limits.reviews_source == "preset"

    same_day = content.get_deck_today_limits(user, deck_id, at=DAY_ONE)
    assert same_day.today_new_per_day == 2

    next_day = content.get_deck_today_limits(user, deck_id, at=DAY_TWO)
    assert next_day.today_new_per_day is None
    assert next_day.new_source == "preset"

    content.clear_deck_today_limits(user, deck_id, at=DAY_ONE)
    cleared = content.get_deck_today_limits(user, deck_id, at=DAY_ONE)
    assert cleared.today_new_per_day is None
    assert cleared.new_source == "preset"


def test_parent_override_does_not_reach_a_subdeck(
    content: ContentService,
    user: UserId,
) -> None:
    parent_id = _default_deck_id(content, user)
    preset = content.list_presets(user)[0]
    child = content.create_deck(
        user,
        name="Child",
        preset_id=preset.id,
        parent_id=parent_id,
    )
    content.update_deck(
        user,
        parent_id,
        new_per_day=1,
        change_new_per_day=True,
    )

    limits = content.deck_daily_limits(
        user,
        (parent_id, child.id),
        STUDY_DAY_ONE,
    )
    assert limits[parent_id].new_per_day == 1
    assert limits[parent_id].new_source == "deck"
    assert limits[child.id].new_per_day == preset.limits.new_per_day
    assert limits[child.id].new_source == "preset"


def test_deck_today_limits_api(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _default_deck_id(content, user)

    patched = client.patch(
        f"/v1/decks/{deck_id}",
        json={"new_per_day": 7, "reviews_per_day": 8},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["new_per_day"] == 7
    assert patched.json()["reviews_per_day"] == 8

    current = client.get(f"/v1/decks/{deck_id}/daily-limits/today")
    assert current.status_code == 200, current.text
    body = current.json()
    assert body["new_per_day"] == 7
    assert body["reviews_per_day"] == 8
    assert body["new_source"] == "deck"

    put = client.put(
        f"/v1/decks/{deck_id}/daily-limits/today",
        json={"new_per_day": 4},
    )
    assert put.status_code == 200, put.text
    body = put.json()
    assert body["today"]["new_per_day"] == 4
    assert body["new_source"] == "today"

    cleared = client.delete(f"/v1/decks/{deck_id}/daily-limits/today")
    assert cleared.status_code == 204

    bad = client.put(
        f"/v1/decks/{deck_id}/daily-limits/today",
        json={"new_per_day": -1},
    )
    assert bad.status_code == 422
