"""Cram grading: only the first grade of a study day schedules (ADR 0204)."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(client: TestClient, front: str = "Cram question") -> str:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
        },
    )
    assert created.status_code == 201, created.text
    return created.json()["cards"][0]["card_id"]


def _cram(client: TestClient, card_id: str, rating: int = 3) -> dict:
    response = client.post(
        "/v1/reviews/cram",
        json={"card_id": card_id, "rating": rating},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_first_grade_schedules_and_repeat_is_practice(client: TestClient) -> None:
    card_id = _create_basic(client)

    first = _cram(client, card_id)
    assert first["scheduled"] is True
    assert first["review"] is not None
    assert first["preview"] is None
    assert first["review"]["rating"] == 3
    assert client.get("/v1/sessions").json() == []

    second = _cram(client, card_id)
    assert second["scheduled"] is False
    assert second["review"] is None
    assert second["preview"] is not None
    assert second["preview"]["rating"] == 3
    assert second["card"]["version"] == first["card"]["version"]

    history = client.get(f"/v1/cards/{card_id}/history").json()
    assert len(history) == 1

    stats = client.get("/v1/stats/summary").json()
    assert stats["kind_breakdown"] == {"normal": 1}


def test_an_earlier_review_makes_cram_practice(client: TestClient) -> None:
    card_id = _create_basic(client, "Already reviewed")
    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": card_id, "rating": 3},
    )
    assert reviewed.status_code == 200, reviewed.text

    cram = _cram(client, card_id)
    assert cram["scheduled"] is False
    assert cram["review"] is None
    assert cram["preview"] is not None
    assert len(client.get(f"/v1/cards/{card_id}/history").json()) == 1


def test_bypass_limits_requires_a_sessionless_review(client: TestClient) -> None:
    card_id = _create_basic(client, "Bypass")
    response = client.post(
        "/v1/reviews",
        json={
            "session_id": str(uuid4()),
            "card_id": card_id,
            "rating": 3,
            "bypass_limits": True,
        },
    )
    assert response.status_code == 422


def test_undo_reopens_cram_authority(client: TestClient) -> None:
    card_id = _create_basic(client, "Undo cram")
    first = _cram(client, card_id)
    log_id = first["review"]["log_id"]

    undo = client.post(f"/v1/reviews/{log_id}/undo")
    assert undo.status_code == 200, undo.text
    assert client.get(f"/v1/cards/{card_id}/history").json() == []

    again = _cram(client, card_id)
    assert again["scheduled"] is True
    assert again["review"] is not None
    assert client.get("/v1/sessions").json() == []
