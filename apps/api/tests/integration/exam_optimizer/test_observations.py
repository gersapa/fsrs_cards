"""Integration tests for reset-safe observations from real review logs."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer.observations import (
    minimum_data_check,
    read_observations,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs


def _create_card(client: TestClient, front: str) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    return UUID(note.json()["cards"][0]["card_id"])


def _review(client: TestClient, card_id: UUID, rating: int) -> None:
    response = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(card_id), "rating": rating},
    )
    assert response.status_code == 200, response.text


def _log_count(context: AppContext) -> int:
    with context.session_factory() as session:
        return int(
            session.execute(
                select(func.count()).select_from(review_logs)
            ).scalar_one()
        )


def test_read_observations_segments_a_real_reset_episode(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _create_card(client, "Observation card")
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    reset = client.post(f"/v1/cards/{card_id}/reset")
    assert reset.status_code == 204, reset.text
    _review(client, card_id, 3)

    user_id = context.local_profile_lock.user_id()
    before = _log_count(context)
    readiness = read_observations(context.session_factory, user_id)
    after = _log_count(context)

    # The adapter is strictly read-only.
    assert after == before == 4

    assert readiness.total_observations == 4
    assert readiness.episode_count == 2
    assert readiness.reset_episode_count == 1
    assert readiness.excluded_post_reset == 1
    assert readiness.eligible_observations == 3

    assert [len(episode.observations) for episode in readiness.episodes] == [3, 1]
    assert [episode.starts_at_reset for episode in readiness.episodes] == [
        False,
        True,
    ]

    assert all(
        observation.review_time.tzinfo is not None
        for observation in readiness.observations
    )
    assert all(observation.log_id for observation in readiness.observations)
    assert dict(readiness.rating_distribution) == {"GOOD": 4}
    assert sum(readiness.state_distribution.values()) == 4
    assert readiness.state_distribution["NEW"] >= 2

    (boundary,) = readiness.reset_boundaries
    assert boundary.card_id == str(card_id)
    assert boundary.episode_index == 1
    assert boundary.observation_count == 1
    assert boundary.starts_at == readiness.episodes[1].observations[0].review_time
    assert boundary.preceding_observation_at is not None

    assert any("opt-in and sample-gated" in warning for warning in readiness.warnings)
    assert any(
        "reset_boundaries_detected" in warning for warning in readiness.warnings
    )


def test_thin_library_fails_the_minimum_guard(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _create_card(client, "Thin card")
    _review(client, card_id, 3)

    user_id = context.local_profile_lock.user_id()
    readiness = read_observations(context.session_factory, user_id)

    assert readiness.total_observations == 1
    assert readiness.reset_episode_count == 0
    assert readiness.excluded_post_reset == 0
    assert readiness.eligible_observations == 1

    assert minimum_data_check(readiness, 50).meets_minimum is False
    assert minimum_data_check(readiness, 1).meets_minimum is True

    # The report never treats a thin library as ready.
    payload = readiness.to_dict()
    assert payload["eligible_observations"] == 1


def test_read_observations_rejects_a_naive_window(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _create_card(client, "Window card")
    _review(client, card_id, 3)
    user_id = context.local_profile_lock.user_id()

    with pytest.raises(ValueError, match="timezone-aware"):
        read_observations(
            context.session_factory,
            user_id,
            since=datetime(2026, 1, 1),
        )
