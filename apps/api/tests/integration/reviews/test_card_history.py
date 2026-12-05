"""HTTP contract for the card review-history read model."""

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
            "fields": {"front": "History question", "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review(client: TestClient, card_id: str, rating: int) -> dict:
    response = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": card_id,
            "rating": rating,
            "review_log_id": str(uuid4()),
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_card_history_adds_cumulative_and_fsrs_facts(
    client: TestClient,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)
    _review(client, card_id, 3)

    response = client.get(f"/v1/cards/{card_id}/history")
    assert response.status_code == 200, response.text
    rows = response.json()

    assert len(rows) == 2
    # Newest first, matching the existing history contract.
    newest, oldest = rows
    assert [row["sequence"] for row in rows] == [1, 0]
    assert newest["reps"] == 2
    assert newest["lapses"] == 0
    assert newest["postponements"] == 0
    assert newest["review_type"] == "Learning"
    assert isinstance(newest["retrievability"], float)
    assert 0.0 <= newest["retrievability"] <= 1.0
    assert isinstance(newest["utc_offset_minutes"], int)

    # The first review has no prior stability, so no recall estimate exists.
    assert oldest["sequence"] == 0
    assert oldest["reps"] == 1
    assert oldest["retrievability"] is None

    limited = client.get(f"/v1/cards/{card_id}/history?limit=1").json()
    assert len(limited) == 1
    assert limited[0]["sequence"] == 1
    assert limited[0]["reps"] == 2


def test_next_review_describes_the_waiting_schedule(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    new_card = client.get(f"/v1/cards/{card_id}/history/next")
    assert new_card.status_code == 200, new_card.text
    new_body = new_card.json()
    assert new_body["review_type"] == "New"
    # The Next row counts the repetition that is still to come.
    assert new_body["reps"] == 1
    assert new_body["lapses"] == 0
    assert new_body["scheduled_interval_seconds"] is None
    assert new_body["stability"] is None
    assert new_body["difficulty"] is None
    assert new_body["retrievability"] is None

    _review(client, card_id, 3)

    learning = client.get(f"/v1/cards/{card_id}/history/next").json()
    assert learning["review_type"] == "Learning"
    assert learning["reps"] == 2
    assert learning["scheduled_interval_seconds"] is not None
    assert 0 < learning["scheduled_interval_seconds"] < 86_400

    _review(client, card_id, 3)

    response = client.get(f"/v1/cards/{card_id}/history/next")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["review_type"] == "Review"
    assert body["reps"] == 3
    assert body["lapses"] == 0
    # The ideal interval is the one the newest review scheduled, not the
    # elapsed wait to the day-start due instant.
    newest = client.get(f"/v1/cards/{card_id}/history").json()[0]
    assert body["scheduled_interval_seconds"] == newest["scheduled_interval_seconds"]
    assert body["stability"] is not None
    assert body["difficulty"] is not None
    assert isinstance(body["retrievability"], float)
    assert body["utc_offset_minutes"] is not None
