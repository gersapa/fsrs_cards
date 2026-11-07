"""Deck and note-move proposal contracts."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _preset(client: TestClient) -> str:
    return str(client.get("/v1/presets").json()[0]["preset_id"])


def _deck(
    client: TestClient,
    name: str,
    *,
    parent_id: str | None = None,
    preset_id: str | None = None,
) -> dict[str, object]:
    body: dict[str, object] = {
        "name": name,
        "preset_id": preset_id or _preset(client),
    }
    if parent_id is not None:
        body["parent_id"] = parent_id
    response = client.post("/v1/decks", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _note(client: TestClient, deck_id: str, front: str) -> dict[str, object]:
    response = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": front, "back": "Answer"},
            "tags": ["organization"],
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _deck_proposal(
    client: TestClient,
    decks: list[dict[str, object]],
) -> dict[str, object]:
    response = client.post(
        "/v1/assistant/deck-proposals",
        json={
            "client_request_id": str(uuid4()),
            "title": "Organize",
            "decks": decks,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _move_proposal(
    client: TestClient,
    deck_id: str,
    note_ids: list[str],
    *,
    selection: dict[str, object] | None = None,
) -> dict[str, object]:
    response = client.post(
        "/v1/assistant/move-proposals",
        json={
            "client_request_id": str(uuid4()),
            "title": "Move",
            "deck_id": deck_id,
            "note_ids": note_ids,
            **({"selection": selection} if selection is not None else {}),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _deck_ids(client: TestClient) -> set[str]:
    return {
        str(deck["deck_id"])
        for deck in client.get("/v1/decks").json()
    }


def test_deck_tree_approve_and_undo(client: TestClient) -> None:
    preset = _preset(client)
    proposal = _deck_proposal(
        client,
        [
            {"key": "root", "name": "Proposed area", "preset_id": preset},
            {"key": "child", "name": "Child area", "parent_key": "root"},
        ],
    )
    assert proposal["kind"] == "create_deck"
    assert proposal["status"] == "pending"
    assert proposal["items"][0]["validation"]["path"] == "Proposed area"
    assert (
        proposal["items"][1]["validation"]["path"]
        == "Proposed area::Child area"
    )
    assert proposal["items"][1]["validation"]["preset_name"]

    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    applied = approved.json()
    assert applied["status"] == "applied"
    root_id = applied["items"][0]["result"]["deck_id"]
    child_id = applied["items"][1]["result"]["deck_id"]
    decks = {
        str(deck["deck_id"]): deck for deck in client.get("/v1/decks").json()
    }
    assert decks[root_id]["name"] == "Proposed area"
    assert str(decks[child_id]["parent_id"]) == root_id

    undone = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/undo"
    )
    assert undone.status_code == 200, undone.text
    remaining = _deck_ids(client)
    assert root_id not in remaining
    assert child_id not in remaining


def test_deck_proposal_rejects_bad_trees(client: TestClient) -> None:
    preset = _preset(client)
    cycle = client.post(
        "/v1/assistant/deck-proposals",
        json={
            "client_request_id": str(uuid4()),
            "decks": [
                {"key": "a", "name": "A", "parent_key": "b"},
                {"key": "b", "name": "B", "parent_key": "a"},
            ],
        },
    )
    assert cycle.status_code == 422
    assert "cycle" in cycle.json()["error"]["message"].lower()

    unknown = client.post(
        "/v1/assistant/deck-proposals",
        json={
            "client_request_id": str(uuid4()),
            "decks": [{"key": "a", "name": "A", "parent_key": "missing"}],
        },
    )
    assert unknown.status_code == 422
    assert "unknown parent" in unknown.json()["error"]["message"].lower()

    existing = _deck(client, "Taken name")
    assert existing["deck_id"]
    duplicate = _deck_proposal(
        client,
        [{"key": "dup", "name": "Taken name", "preset_id": preset}],
    )
    assert duplicate["status"] == "needs_fix"
    assert (
        "sibling"
        in duplicate["items"][0]["validation"]["error"].lower()
    )


def test_deck_without_preset_needs_fix(client: TestClient) -> None:
    proposal = _deck_proposal(
        client,
        [{"key": "root", "name": "No preset area"}],
    )
    assert proposal["status"] == "needs_fix"
    assert "preset" in proposal["items"][0]["validation"]["error"].lower()


def test_move_notes_approve_and_undo(client: TestClient) -> None:
    source = _deck(client, "Move source")
    target = _deck(client, "Move target")
    note = _note(client, str(source["deck_id"]), "Movable question")

    proposal = _move_proposal(
        client,
        str(target["deck_id"]),
        [str(note["note_id"])],
    )
    assert proposal["kind"] == "move_notes"
    item = proposal["items"][0]
    assert item["validation"]["note_count"] == 1
    assert item["validation"]["destination_path"] == "Move target"
    assert item["validation"]["preset_applies"] is True
    assert item["validation"]["destination_preset"]
    assert item["validation"]["sample"][0]["preview"] == "Movable question"

    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    moved = client.get(f"/v1/notes/{note['note_id']}").json()
    assert moved["deck_id"] == str(target["deck_id"])

    undone = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/undo"
    )
    assert undone.status_code == 200, undone.text
    restored = client.get(f"/v1/notes/{note['note_id']}").json()
    assert restored["deck_id"] == str(source["deck_id"])


def test_undo_move_conflicts_after_another_move(
    client: TestClient,
) -> None:
    source = _deck(client, "Undo source")
    target = _deck(client, "Undo target")
    note = _note(client, str(source["deck_id"]), "Undo question")
    proposal = _move_proposal(
        client,
        str(target["deck_id"]),
        [str(note["note_id"])],
    )
    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text

    elsewhere = _deck(client, "Elsewhere")
    manual = client.post(
        "/v1/notes/bulk/deck",
        json={
            "note_ids": [note["note_id"]],
            "deck_id": str(elsewhere["deck_id"]),
        },
    )
    assert manual.status_code == 200, manual.text

    undone = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/undo"
    )
    assert undone.status_code == 409
    assert undone.json()["error"]["code"] == "proposal_conflict"


def test_move_must_stay_inside_the_selection(client: TestClient) -> None:
    source = _deck(client, "Scoped source")
    target = _deck(client, "Scoped target")
    inside = _note(client, str(source["deck_id"]), "Inside move")
    outside = _note(client, str(source["deck_id"]), "Outside move")

    allowed = _move_proposal(
        client,
        str(target["deck_id"]),
        [str(inside["note_id"])],
        selection={"note_ids": [inside["note_id"]], "query": ""},
    )
    assert allowed["status"] == "pending"

    denied = client.post(
        "/v1/assistant/move-proposals",
        json={
            "client_request_id": str(uuid4()),
            "deck_id": str(target["deck_id"]),
            "note_ids": [str(outside["note_id"])],
            "selection": {
                "note_ids": [str(inside["note_id"])],
                "query": "",
            },
        },
    )
    assert denied.status_code == 422
    assert denied.json()["error"]["code"] == "empty_selection"


def test_undo_deck_conflicts_when_it_has_notes(
    client: TestClient,
) -> None:
    preset = _preset(client)
    proposal = _deck_proposal(
        client,
        [{"key": "root", "name": "Used area", "preset_id": preset}],
    )
    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    deck_id = approved.json()["items"][0]["result"]["deck_id"]
    _note(client, deck_id, "Occupying question")

    undone = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/undo"
    )
    assert undone.status_code == 409
    assert undone.json()["error"]["code"] == "proposal_conflict"
    assert deck_id in _deck_ids(client)


def test_bridge_organization_requires_propose_scope(
    client: TestClient,
) -> None:
    preset = _preset(client)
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

    presets = client.get(
        "/v1/bridge/presets",
        headers={"Authorization": f"Bearer {read_token}"},
    )
    assert presets.status_code == 200, presets.text
    assert presets.json()[0]["preset_id"]

    denied = client.post(
        "/v1/bridge/deck-proposals",
        json={
            "client_request_id": str(uuid4()),
            "decks": [
                {"key": "a", "name": "Bridge area", "preset_id": preset}
            ],
        },
        headers={"Authorization": f"Bearer {read_token}"},
    )
    assert denied.status_code == 403

    allowed = client.post(
        "/v1/bridge/deck-proposals",
        json={
            "client_request_id": str(uuid4()),
            "decks": [
                {"key": "a", "name": "Bridge area", "preset_id": preset}
            ],
        },
        headers={"Authorization": f"Bearer {propose_token}"},
    )
    assert allowed.status_code == 201, allowed.text
    assert allowed.json()["kind"] == "create_deck"
