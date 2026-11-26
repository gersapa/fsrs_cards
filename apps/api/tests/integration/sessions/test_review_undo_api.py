"""HTTP contract for one-step review undo (ADR 0164)."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(client: TestClient, front: str = "Question") -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_undo_restores_the_card_and_removes_the_review(
    client: TestClient,
) -> None:
    note = _create_basic(client, "Undo this")
    card_id = note["cards"][0]["card_id"]
    log_id = str(uuid4())

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": card_id,
            "rating": 3,
            "review_log_id": log_id,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["card"]["reps"] == 1

    undone = client.post(f"/v1/reviews/{log_id}/undo")
    assert undone.status_code == 200, undone.text
    body = undone.json()
    assert body["log_id"] == log_id
    assert body["session"] is None
    assert body["card"]["card_id"] == card_id
    assert body["card"]["state"] == 0
    assert body["card"]["reps"] == 0
    assert body["card"]["lapses"] == 0

    history = client.get(f"/v1/cards/{card_id}/history")
    assert history.status_code == 200, history.text
    assert history.json() == []
    assert client.get("/v1/stats/summary").json()["kind_breakdown"] == {}


def test_undo_errors_use_the_error_envelope(client: TestClient) -> None:
    missing = client.post(f"/v1/reviews/{uuid4()}/undo")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"

    note = _create_basic(client, "Stale undo")
    card_id = note["cards"][0]["card_id"]
    first_log = str(uuid4())
    assert (
        client.post(
            "/v1/reviews",
            json={
                "session_id": None,
                "card_id": card_id,
                "rating": 3,
                "review_log_id": first_log,
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/v1/reviews",
            json={
                "session_id": None,
                "card_id": card_id,
                "rating": 3,
                "review_log_id": str(uuid4()),
            },
        ).status_code
        == 200
    )

    stale = client.post(f"/v1/reviews/{first_log}/undo")
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "review_not_latest"


def test_undo_reopens_a_completed_session(client: TestClient) -> None:
    note = _create_basic(client, "Only card")
    card_id = note["cards"][0]["card_id"]
    started = client.post(
        "/v1/sessions",
        json={
            "scope": {"card_ids": [card_id]},
            "settings": {"randomization_mode": "off"},
            "seed": 42,
        },
    )
    assert started.status_code == 201, started.text
    state = started.json()
    session_id = state["session"]["session_id"]

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": session_id,
            "card_id": card_id,
            "rating": 3,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["session"]["session"]["status"] == "ended"
    log_id = reviewed.json()["review"]["log_id"]
    assert (
        reviewed.json()["session"]["session"]["ended_reason"] == "completed"
    )

    undone = client.post(f"/v1/reviews/{log_id}/undo")
    assert undone.status_code == 200, undone.text
    reopened = undone.json()["session"]
    assert reopened["session"]["status"] == "active"
    assert reopened["session"]["ended_reason"] is None
    assert reopened["counts"]["planned"] == 1
