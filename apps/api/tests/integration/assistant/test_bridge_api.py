"""Automation-token and external bridge contracts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.assistant.automation_tokens import (
    automation_token_events,
    automation_tokens,
)


def _token(
    client: TestClient,
    *,
    scopes: list[str] | None = None,
    name: str = "Test assistant",
) -> dict[str, object]:
    response = client.post(
        "/v1/automation-tokens",
        json={
            "name": name,
            "scopes": scopes or ["read"],
            "expires_in_hours": 24,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _auth(raw: object) -> dict[str, str]:
    return {"Authorization": f"Bearer {raw}"}


def _proposal_body(deck_id: str) -> dict[str, object]:
    return {
        "client_request_id": str(uuid4()),
        "kind": "create_notes",
        "title": "Bridge draft",
        "items": [
            {
                "deck_id": deck_id,
                "note_type": "basic",
                "fields": {"front": "Bridge question", "back": "Bridge answer"},
            }
        ],
    }


def test_create_list_and_revoke(client: TestClient) -> None:
    created = _token(client)
    raw = created["token"]
    assert isinstance(raw, str)
    assert raw.startswith("fsrs_at_")
    assert created["scopes"] == ["read"]
    assert created["token_prefix"] == raw[: len("fsrs_at_") + 6]

    listed = client.get("/v1/automation-tokens").json()
    assert len(listed) == 1
    assert "token" not in listed[0]
    assert "token_hash" not in listed[0]
    assert listed[0]["token_id"] == created["token_id"]

    bridge = client.get("/v1/bridge/decks", headers=_auth(raw))
    assert bridge.status_code == 200, bridge.text
    assert listed[0]["last_used_at"] is None  # the list was read before the call

    refreshed = client.get("/v1/automation-tokens").json()
    assert refreshed[0]["last_used_at"] is not None

    revoked = client.delete(
        f"/v1/automation-tokens/{created['token_id']}"
    )
    assert revoked.status_code == 204
    assert client.get("/v1/bridge/decks", headers=_auth(raw)).status_code == 401


def test_read_token_cannot_propose(client: TestClient) -> None:
    raw = _token(client)["token"]
    deck = client.get("/v1/decks").json()[0]
    response = client.post(
        "/v1/bridge/proposals",
        json=_proposal_body(deck["deck_id"]),
        headers=_auth(raw),
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "insufficient_scope"


def test_propose_token_can_draft_but_cannot_approve(client: TestClient) -> None:
    raw = _token(client, scopes=["read", "propose"])["token"]
    deck = client.get("/v1/decks").json()[0]
    response = client.post(
        "/v1/bridge/proposals",
        json=_proposal_body(deck["deck_id"]),
        headers=_auth(raw),
    )
    assert response.status_code == 201, response.text
    batch = response.json()
    assert batch["status"] == "pending"

    summary = client.get(
        "/v1/bridge/inbox-summary",
        headers=_auth(raw),
    )
    assert summary.status_code == 200
    assert summary.json()["pending_items"] == 1

    approve = client.post(
        f"/v1/bridge/proposals/{batch['batch_id']}/approve",
        headers=_auth(raw),
    )
    assert approve.status_code == 404


def test_bridge_read_tools(client: TestClient) -> None:
    raw = _token(client)["token"]
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Bridge read question",
                "back": "Bridge read answer",
            },
            "tags": ["bridge"],
        },
    )
    assert created.status_code == 201, created.text
    note_id = created.json()["note_id"]

    search = client.post(
        "/v1/bridge/search-cards",
        json={"query": "Bridge read question", "limit": 5},
        headers=_auth(raw),
    )
    assert search.status_code == 200, search.text
    assert search.json()["items"][0]["note_id"] == note_id

    note = client.post(
        "/v1/bridge/get-note",
        json={"note_id": note_id},
        headers=_auth(raw),
    )
    assert note.status_code == 200, note.text
    assert note.json()["fields"]["front"] == "Bridge read question"

    types = client.get("/v1/bridge/note-types", headers=_auth(raw))
    assert types.status_code == 200
    assert any(row["key"] == "basic" for row in types.json())

    one = client.post(
        "/v1/bridge/note-type",
        json={"note_type": "basic"},
        headers=_auth(raw),
    )
    assert one.status_code == 200
    assert one.json()["fields"][0]["name"] == "front"


def test_expired_and_unknown_tokens_are_rejected(
    client: TestClient,
    context: AppContext,
) -> None:
    created = _token(client)
    raw = created["token"]
    with context.session_factory() as session:
        session.execute(
            update(automation_tokens)
            .where(
                automation_tokens.c.token_id == UUID(str(created["token_id"])),
            )
            .values(expires_at=datetime.now(UTC) - timedelta(hours=1))
        )
        session.commit()
    assert client.get("/v1/bridge/decks", headers=_auth(raw)).status_code == 401
    assert (
        client.get(
            "/v1/bridge/decks",
            headers=_auth("fsrs_at_unknown"),
        ).status_code
        == 401
    )
    assert client.get("/v1/bridge/decks").status_code == 401


def test_events_are_recorded(client: TestClient, context: AppContext) -> None:
    created = _token(client)
    raw = created["token"]
    client.get("/v1/bridge/decks", headers=_auth(raw))
    deck = client.get("/v1/decks").json()[0]
    client.post(
        "/v1/bridge/proposals",
        json=_proposal_body(deck["deck_id"]),
        headers=_auth(raw),
    )
    with context.session_factory() as session:
        rows = session.execute(
            select(automation_token_events.c.event).where(
                automation_token_events.c.token_id
                == UUID(str(created["token_id"]))
            )
        ).all()
    events = [row[0] for row in rows]
    assert "created" in events
    assert "call" in events
    assert "denied" in events


def test_token_requires_read_scope(client: TestClient) -> None:
    response = client.post(
        "/v1/automation-tokens",
        json={"name": "Bad", "scopes": ["propose"], "expires_in_hours": 24},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "automation_token_scope"
