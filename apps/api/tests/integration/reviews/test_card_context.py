"""HTTP contract for the Review panel's per-card context statistics."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(client: TestClient) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Stats question", "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review(
    client: TestClient,
    card_id: str,
    rating: int,
    *,
    duration_ms: int | None = None,
) -> dict:
    payload = {
        "session_id": None,
        "card_id": card_id,
        "rating": rating,
        "review_log_id": str(uuid4()),
    }
    if duration_ms is not None:
        payload["duration_ms"] = duration_ms
    response = client.post("/v1/reviews", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def _context(client: TestClient, card_id: str) -> dict:
    response = client.get(f"/v1/review/cards/{card_id}/context")
    assert response.status_code == 200, response.text
    return response.json()


def test_review_context_stats_start_empty(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    body = _context(client, card_id)
    stats = body["stats"]

    assert stats["review_state_count"] == 0
    assert stats["correct_review_count"] == 0
    assert stats["postponement_count"] == 0
    assert stats["measured_count"] == 0
    assert stats["fastest_duration_ms"] is None
    assert stats["slowest_duration_ms"] is None
    assert stats["average_duration_ms"] is None
    assert stats["total_duration_ms"] == 0
    assert stats["scheduled_interval_seconds"] is None


def test_review_context_stats_use_review_state_and_measured_attempts(
    client: TestClient,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    _review(client, card_id, 3, duration_ms=1000)
    _review(client, card_id, 3, duration_ms=2000)
    # The third Good lands in the review state; the duration is missing.
    _review(client, card_id, 3)

    body = _context(client, card_id)
    stats = body["stats"]
    newest = body["history"][0]

    # Learning attempts are repetitions, not reviews.
    assert stats["review_state_count"] == 1
    assert stats["correct_review_count"] == 1
    assert stats["measured_count"] == 2
    assert stats["fastest_duration_ms"] == 1000
    assert stats["slowest_duration_ms"] == 2000
    assert stats["average_duration_ms"] == 1500
    assert stats["total_duration_ms"] == 3000
    assert (
        stats["scheduled_interval_seconds"]
        == newest["scheduled_interval_seconds"]
    )


def test_review_context_stats_count_a_lapse_as_a_review(
    client: TestClient,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    _review(client, card_id, 3)
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    _review(client, card_id, 1, duration_ms=4000)

    stats = _context(client, card_id)["stats"]

    # The Again is a review-state attempt and a failure, so it counts as a
    # review without counting as correct.
    assert stats["review_state_count"] == 2
    assert stats["correct_review_count"] == 1
    assert stats["measured_count"] == 1
    assert stats["fastest_duration_ms"] == 4000
    assert stats["slowest_duration_ms"] == 4000
    assert stats["average_duration_ms"] == 4000
    assert stats["total_duration_ms"] == 4000
