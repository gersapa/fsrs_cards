"""HTTP flows for the session-history recycle bin."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _create_card(client: TestClient, front: str = "Recycle question") -> str:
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
    return created.json()["cards"][0]["card_id"]


def _start(client: TestClient, **extra: object) -> dict:
    response = client.post(
        "/v1/sessions",
        json={
            "settings": {"randomization_mode": "off"},
            "seed": 7,
            **extra,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_soft_delete_moves_an_active_session_to_the_bin(
    client: TestClient,
) -> None:
    _create_card(client)
    state = _start(client)
    session_id = state["session"]["session_id"]

    deleted = client.delete(f"/v1/sessions/{session_id}")
    assert deleted.status_code == 204

    assert client.get("/v1/sessions").json() == []
    rows = client.get("/v1/sessions?deleted=true").json()
    assert [row["session_id"] for row in rows] == [session_id]
    assert rows[0]["status"] == "paused"
    assert rows[0]["deleted_at"] is not None

    assert client.get("/v1/sessions/active").json() is None
    assert client.get(f"/v1/sessions/{session_id}").status_code == 404
    state = client.get(f"/v1/sessions/{session_id}?include_deleted=true")
    assert state.status_code == 200
    assert state.json()["session"]["status"] == "paused"
    assert state.json()["counts"]["planned"] == 1

    # Deleting an already-deleted session is a no-op.
    assert client.delete(f"/v1/sessions/{session_id}").status_code == 204


def test_restore_returns_a_paused_session_that_can_resume(
    client: TestClient,
) -> None:
    _create_card(client)
    state = _start(client)
    session_id = state["session"]["session_id"]
    assert client.delete(f"/v1/sessions/{session_id}").status_code == 204

    restored = client.post(f"/v1/sessions/{session_id}/restore")
    assert restored.status_code == 204
    rows = client.get("/v1/sessions").json()
    assert any(
        row["session_id"] == session_id and row["status"] == "paused"
        for row in rows
    )

    resumed = client.post(f"/v1/sessions/{session_id}/resume")
    assert resumed.status_code == 200
    assert resumed.json()["session"]["status"] == "active"

    # Restore and purge are recycle-bin operations only.
    assert client.post(f"/v1/sessions/{session_id}/restore").status_code == 409
    assert client.delete(f"/v1/sessions/{session_id}/purge").status_code == 409


def test_purge_removes_the_session_and_items_but_keeps_review_logs(
    client: TestClient,
) -> None:
    card_id = _create_card(client)
    state = _start(client)
    session_id = state["session"]["session_id"]

    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": session_id, "card_id": card_id, "rating": 3},
    )
    assert reviewed.status_code == 200, reviewed.text

    assert client.delete(f"/v1/sessions/{session_id}").status_code == 204
    assert client.delete(f"/v1/sessions/{session_id}/purge").status_code == 204

    assert client.get("/v1/sessions?deleted=true").json() == []
    assert (
        client.get(f"/v1/sessions/{session_id}?include_deleted=true").status_code
        == 404
    )
    history = client.get(f"/v1/cards/{card_id}/history")
    assert history.status_code == 200
    assert len(history.json()) == 1
    assert client.delete(f"/v1/sessions/{session_id}/purge").status_code == 404


def test_soft_delete_keeps_the_filtered_tag_until_purge(
    client: TestClient,
) -> None:
    card_id = _create_card(client, "Filtered recycle")
    deck = client.get("/v1/decks").json()[0]
    state = _start(
        client,
        filtered=True,
        scope={"deck_ids": [deck["deck_id"]], "include_new": True},
        seed=9,
    )
    session_id = state["session"]["session_id"]
    assert state["items"][0]["source_kind"] == "filtered"

    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": session_id, "card_id": card_id, "rating": 3},
    )
    assert reviewed.status_code == 200, reviewed.text
    before = client.get("/v1/stats/summary").json()["kind_breakdown"]
    assert before.get("filtered") == 1

    assert client.delete(f"/v1/sessions/{session_id}").status_code == 204
    after_delete = client.get("/v1/stats/summary").json()["kind_breakdown"]
    assert after_delete == before

    # Purge removes the item tag; the log remains and reports as normal.
    assert client.delete(f"/v1/sessions/{session_id}/purge").status_code == 204
    after_purge = client.get("/v1/stats/summary").json()["kind_breakdown"]
    assert after_purge.get("normal") == 1
