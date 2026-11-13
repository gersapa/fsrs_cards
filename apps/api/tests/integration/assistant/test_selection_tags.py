"""Selection resolution and tag-proposal contracts."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _deck(client: TestClient) -> str:
    return str(client.get("/v1/decks").json()[0]["deck_id"])


def _note(
    client: TestClient,
    deck_id: str,
    front: str,
    *,
    tags: list[str] | None = None,
) -> str:
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": front, "back": f"{front} answer"},
            "tags": tags or [],
        },
    )
    assert response.status_code == 201, response.text
    return str(response.json()["note_id"])


def _tags(client: TestClient, note_id: str) -> list[str]:
    response = client.get(f"/v1/notes/{note_id}")
    assert response.status_code == 200, response.text
    return response.json()["tags"]


def _tag_batch(
    client: TestClient,
    *,
    mode: str,
    tags: list[str],
    **scope: object,
) -> dict[str, object]:
    response = client.post(
        "/v1/assistant/tag-proposals",
        json={
            "client_request_id": str(uuid4()),
            "title": "Tag proposal",
            "mode": mode,
            "tags": tags,
            **scope,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_selection_by_notes_and_query(client: TestClient) -> None:
    deck = _deck(client)
    first = _note(client, deck, "Selection one", tags=["biology"])
    second = _note(client, deck, "Selection two", tags=["biology"])

    page = client.post(
        "/v1/assistant/selection",
        json={
            "scope": {"note_ids": [first, second], "query": ""},
            "offset": 0,
            "limit": 1,
        },
    )
    assert page.status_code == 200, page.text
    body = page.json()
    assert body["total"] == 2
    assert body["has_more"] is True
    assert len(body["items"]) == 1
    assert body["items"][0]["note_id"] == first

    query = client.post(
        "/v1/assistant/selection",
        json={
            "scope": {"query": "tag:biology"},
            "offset": 0,
            "limit": 20,
        },
    )
    assert query.status_code == 200
    assert query.json()["total"] == 2

    empty = client.post(
        "/v1/assistant/selection",
        json={"scope": {"note_ids": [], "query": ""}},
    )
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "empty_selection"


def test_add_tags_approve_and_undo_preserves_marked(
    client: TestClient,
) -> None:
    deck = _deck(client)
    first = _note(client, deck, "Tag one", tags=["biology"])
    second = _note(client, deck, "Tag two", tags=["biology"])
    marked = client.put(
        f"/v1/notes/{second}/marked",
        json={"marked": True},
    )
    assert marked.status_code == 200, marked.text

    batch = _tag_batch(
        client,
        mode="add",
        tags=["reviewed"],
        query="tag:biology",
    )
    assert batch["kind"] == "add_tags"
    assert batch["status"] == "pending"
    assert batch["items"][0]["validation"]["note_count"] == 2

    approved = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "applied"
    assert "reviewed" in _tags(client, first)
    assert {"reviewed", "marked"} <= set(_tags(client, second))

    undone = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/undo"
    )
    assert undone.status_code == 200, undone.text
    assert "reviewed" not in _tags(client, first)
    assert "reviewed" not in _tags(client, second)
    assert "marked" in _tags(client, second)


def test_selection_intersection_blocks_out_of_scope_notes(
    client: TestClient,
) -> None:
    deck = _deck(client)
    inside = _note(client, deck, "Inside selection", tags=["biology"])
    outside = _note(client, deck, "Outside selection", tags=["biology"])

    batch = _tag_batch(
        client,
        mode="add",
        tags=["scoped"],
        note_ids=[inside, outside],
        selection={"note_ids": [inside], "query": ""},
    )
    approved = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    assert "scoped" in _tags(client, inside)
    assert "scoped" not in _tags(client, outside)


def test_remove_and_replace_tags(client: TestClient) -> None:
    deck = _deck(client)
    note_id = _note(
        client,
        deck,
        "Replace me",
        tags=["one", "two", "marked"],
    )

    removed = _tag_batch(
        client,
        mode="remove",
        tags=["two"],
        note_ids=[note_id],
    )
    assert client.post(
        f"/v1/assistant/proposals/{removed['batch_id']}/approve"
    ).status_code == 200
    assert _tags(client, note_id) == ["marked", "one"]

    replaced = _tag_batch(
        client,
        mode="replace",
        tags=["three"],
        note_ids=[note_id],
    )
    assert client.post(
        f"/v1/assistant/proposals/{replaced['batch_id']}/approve"
    ).status_code == 200
    assert _tags(client, note_id) == ["marked", "three"]


def test_undo_conflicts_after_manual_tag_edit(client: TestClient) -> None:
    deck = _deck(client)
    note_id = _note(client, deck, "Conflict note")
    batch = _tag_batch(
        client,
        mode="add",
        tags=["ai"],
        note_ids=[note_id],
    )
    assert client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    ).status_code == 200

    manual = client.patch(
        f"/v1/notes/{note_id}",
        json={"tags": ["manual"]},
    )
    assert manual.status_code == 200, manual.text
    undone = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/undo"
    )
    assert undone.status_code == 409
    assert undone.json()["error"]["code"] == "proposal_conflict"


def test_tag_validation(client: TestClient) -> None:
    deck = _deck(client)
    note_id = _note(client, deck, "Invalid tag note")
    too_long = "x" * 513
    response = client.post(
        "/v1/assistant/tag-proposals",
        json={
            "client_request_id": str(uuid4()),
            "mode": "add",
            "tags": [too_long],
            "note_ids": [note_id],
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"

    allowed = client.post(
        "/v1/assistant/tag-proposals",
        json={
            "client_request_id": str(uuid4()),
            "mode": "add",
            "tags": ["y" * 512],
            "note_ids": [note_id],
        },
    )
    assert allowed.status_code == 201, allowed.text

    response = client.post(
        "/v1/assistant/tag-proposals",
        json={
            "client_request_id": str(uuid4()),
            "mode": "add",
            "tags": [f"tag-{index}" for index in range(21)],
            "note_ids": [note_id],
        },
    )
    assert response.status_code == 422


def test_bridge_tag_proposal_scopes(client: TestClient) -> None:
    deck = _deck(client)
    note_id = _note(client, deck, "Bridge tag note")
    read_token = client.post(
        "/v1/automation-tokens",
        json={"name": "read", "scopes": ["read"], "expires_in_hours": 24},
    ).json()["token"]
    propose_token = client.post(
        "/v1/automation-tokens",
        json={
            "name": "propose",
            "scopes": ["read", "propose"],
            "expires_in_hours": 24,
        },
    ).json()["token"]
    body = {
        "client_request_id": str(uuid4()),
        "mode": "add",
        "tags": ["bridge"],
        "note_ids": [note_id],
    }
    denied = client.post(
        "/v1/bridge/tag-proposals",
        json=body,
        headers={"Authorization": f"Bearer {read_token}"},
    )
    assert denied.status_code == 403

    allowed = client.post(
        "/v1/bridge/tag-proposals",
        json=body,
        headers={"Authorization": f"Bearer {propose_token}"},
    )
    assert allowed.status_code == 201, allowed.text

    selection = client.post(
        "/v1/bridge/selection",
        json={"scope": {"note_ids": [note_id], "query": ""}},
        headers={"Authorization": f"Bearer {read_token}"},
    )
    assert selection.status_code == 200
    assert selection.json()["total"] == 1
