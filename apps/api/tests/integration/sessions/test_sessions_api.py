"""HTTP flows for sessions, reviews, history, and statistics."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(
    client: TestClient,
    front: str = "Question",
    *,
    importance_tier: str = "c",
) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "importance_tier": importance_tier,
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_session_items_expose_tier_letters_and_decimal_values(
    client: TestClient,
) -> None:
    _create_basic(client, "Vital question", importance_tier="a")
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 1},
    )
    assert started.status_code == 201, started.text
    item = started.json()["items"][0]
    assert item["importance_tier"] == "a"
    assert item["importance_value"] == 9.0


def test_session_and_review_flow(client: TestClient) -> None:
    note = _create_basic(client, "API question")
    card_id = note["cards"][0]["card_id"]

    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201, started.text
    state = started.json()
    assert state["session"]["status"] == "active"
    assert state["counts"]["planned"] == 1
    assert state["items"][0]["card_id"] == card_id
    assert state["items"][0]["content"]["question"] == "API question"
    assert state["items"][0]["content"]["note_type"] == "basic"
    assert state["items"][0]["content"]["note_type_name"] == "Basic"
    assert state["items"][0]["content"]["template"] == "basic_forward"
    assert state["items"][0]["content"]["template_name"] == "Forward"
    # The public API exposes the tier letter, not the stored 1-3 integer.
    assert state["items"][0]["importance_tier"] == "c"
    assert state["items"][0]["importance_value"] == 2.0
    session_id = state["session"]["session_id"]
    assert state["next_item_id"] == state["items"][0]["item_id"]

    active = client.get("/v1/sessions/active")
    assert active.status_code == 200
    assert active.json()["session"]["session_id"] == session_id

    preview = client.get(f"/v1/reviews/preview?card_id={card_id}")
    assert preview.status_code == 200, preview.text
    assert len(preview.json()["outcomes"]) == 4
    assert preview.json()["retention_source"] == "preset"

    log_id = str(uuid4())
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": session_id,
            "card_id": card_id,
            "rating": 3,
            "review_log_id": log_id,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    submission = reviewed.json()
    assert submission["review"]["rating"] == 3
    assert submission["review"]["log_id"] == log_id
    assert submission["card"]["reps"] == 1
    assert submission["session"]["session"]["status"] == "ended"
    assert submission["session"]["counts"]["reviewed"] == 1

    retry = client.post(
        "/v1/reviews",
        json={
            "session_id": session_id,
            "card_id": card_id,
            "rating": 3,
            "review_log_id": log_id,
        },
    )
    assert retry.status_code == 200, retry.text
    assert retry.json()["review"]["log_id"] == log_id

    history = client.get(f"/v1/cards/{card_id}/history")
    assert history.status_code == 200
    assert len(history.json()) == 1

    stats = client.get("/v1/stats/summary")
    assert stats.status_code == 200, stats.text
    assert stats.json()["kind_breakdown"] == {"normal": 1}

    sessions = client.get("/v1/sessions")
    assert sessions.status_code == 200
    assert sessions.json()[0]["status"] == "ended"

    empty = client.post("/v1/sessions", json={"settings": {"randomization_mode": "off"}})
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "empty_session"


def test_pause_resume_skip_and_end(client: TestClient) -> None:
    _create_basic(client, "One")
    _create_basic(client, "Two")
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 11},
    )
    assert started.status_code == 201, started.text
    state = started.json()
    session_id = state["session"]["session_id"]

    paused = client.post(f"/v1/sessions/{session_id}/pause")
    assert paused.status_code == 200
    assert paused.json()["session"]["status"] == "paused"
    assert client.get("/v1/sessions/active").json() is None

    resumed = client.post(f"/v1/sessions/{session_id}/resume")
    assert resumed.status_code == 200
    assert resumed.json()["session"]["status"] == "active"

    item_id = resumed.json()["next_item_id"]
    skipped = client.post(f"/v1/session-items/{item_id}/skip")
    assert skipped.status_code == 200
    assert skipped.json()["counts"]["skipped"] == 1
    assert skipped.json()["counts"]["planned"] == 1

    ended = client.post(
        f"/v1/sessions/{session_id}/end",
        json={"reason": "manual"},
    )
    assert ended.status_code == 200
    assert ended.json()["session"]["status"] == "ended"


def test_session_error_envelope(client: TestClient) -> None:
    missing = client.get(f"/v1/sessions/{uuid4()}")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"

    no_session = client.post(
        "/v1/reviews",
        json={
            "session_id": str(uuid4()),
            "card_id": str(uuid4()),
            "rating": 3,
        },
    )
    assert no_session.status_code == 404
    assert no_session.json()["error"]["code"] == "not_found"
