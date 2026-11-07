"""Field rewrite proposal contracts."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _deck(client: TestClient) -> str:
    return str(client.get("/v1/decks").json()[0]["deck_id"])


def _note(
    client: TestClient,
    deck_id: str,
    *,
    front: str = "Rewrite question",
    back: str = "Original answer",
    note_type: str = "basic",
) -> dict[str, object]:
    fields = (
        {"text": front}
        if note_type == "cloze"
        else {"front": front, "back": back}
    )
    response = client.post(
        "/v1/notes",
        json={
            "note_type": note_type,
            "deck_id": deck_id,
            "fields": fields,
            "tags": ["rewrite"],
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _proposal(
    client: TestClient,
    note_id: str,
    fields: dict[str, str],
    *,
    selection: dict[str, object] | None = None,
) -> dict[str, object]:
    response = client.post(
        "/v1/assistant/update-proposals",
        json={
            "client_request_id": str(uuid4()),
            "title": "Rewrite",
            "items": [
                {
                    "note_id": note_id,
                    "fields": fields,
                    "reason": "clearer wording",
                }
            ],
            **({"selection": selection} if selection is not None else {}),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _note_state(client: TestClient, note_id: str) -> dict[str, object]:
    response = client.get(f"/v1/notes/{note_id}")
    assert response.status_code == 200, response.text
    return response.json()


def test_rewrite_approve_and_undo_leave_due_unchanged(
    client: TestClient,
) -> None:
    deck = _deck(client)
    note = _note(client, deck, front="Original question", back="Original answer")
    note_id = str(note["note_id"])
    due_before = note["cards"][0]["due"]

    proposal = _proposal(
        client,
        note_id,
        {"front": "Clearer question", "back": "Clearer answer"},
    )
    assert proposal["kind"] == "update_fields"
    assert proposal["status"] == "pending"
    item = proposal["items"][0]
    assert item["validation"]["changed_fields"] == ["back", "front"]
    assert item["before"]["fields"]["front"] == "Original question"

    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "applied"
    state = _note_state(client, note_id)
    assert state["fields"]["front"] == "Clearer question"
    assert state["fields"]["back"] == "Clearer answer"
    assert state["tags"] == ["rewrite"]
    assert state["cards"][0]["due"] == due_before

    undone = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/undo"
    )
    assert undone.status_code == 200, undone.text
    restored = _note_state(client, note_id)
    assert restored["fields"]["front"] == "Original question"
    assert restored["cards"][0]["due"] == due_before


def test_rewrite_conflicts_after_a_manual_edit(client: TestClient) -> None:
    deck = _deck(client)
    note = _note(client, deck)
    note_id = str(note["note_id"])
    proposal = _proposal(client, note_id, {"back": "Proposed answer"})

    manual = client.patch(
        f"/v1/notes/{note_id}",
        json={"fields": {"front": "Manually edited", "back": "Manual answer"}},
    )
    assert manual.status_code == 200, manual.text

    approved = client.post(
        f"/v1/assistant/proposals/{proposal['batch_id']}/approve"
    )
    assert approved.status_code == 409
    assert approved.json()["error"]["code"] == "proposal_conflict"
    state = _note_state(client, note_id)
    assert state["fields"]["front"] == "Manually edited"


def test_unknown_field_and_noop_need_fix(client: TestClient) -> None:
    deck = _deck(client)
    note = _note(client, deck)
    note_id = str(note["note_id"])

    unknown = _proposal(client, note_id, {"missing": "x"})
    assert unknown["status"] == "needs_fix"
    assert unknown["items"][0]["status"] == "invalid"
    assert "unknown fields" in unknown["items"][0]["validation"]["error"]

    noop = _proposal(client, note_id, {"front": "Rewrite question"})
    assert noop["status"] == "needs_fix"
    assert noop["items"][0]["status"] == "invalid"


def test_cloze_rewrite_is_validated(client: TestClient) -> None:
    deck = _deck(client)
    note = _note(
        client,
        deck,
        note_type="cloze",
        front="Alpha {{c1::beta}}",
    )
    note_id = str(note["note_id"])

    invalid = _proposal(client, note_id, {"text": "no deletion"})
    assert invalid["status"] == "needs_fix"
    assert "cloze" in invalid["items"][0]["validation"]["error"].lower()

    valid = _proposal(
        client,
        note_id,
        {"text": "Alpha {{c1::gamma}}"},
    )
    assert valid["status"] == "pending"
    approved = client.post(
        f"/v1/assistant/proposals/{valid['batch_id']}/approve"
    )
    assert approved.status_code == 200, approved.text
    assert "gamma" in _note_state(client, note_id)["fields"]["text"]


def test_rewrite_must_stay_inside_the_selection(client: TestClient) -> None:
    deck = _deck(client)
    inside = _note(client, deck, front="Inside rewrite")
    outside = _note(client, deck, front="Outside rewrite")
    proposal = _proposal(
        client,
        str(outside["note_id"]),
        {"back": "Outside change"},
        selection={"note_ids": [inside["note_id"]], "query": ""},
    )
    assert proposal["status"] == "needs_fix"
    assert "outside" in proposal["items"][0]["validation"]["error"].lower()


def test_bridge_rewrite_requires_propose_scope(client: TestClient) -> None:
    deck = _deck(client)
    note = _note(client, deck)
    note_id = str(note["note_id"])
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
    denied = client.post(
        "/v1/bridge/update-proposals",
        json={
            "client_request_id": str(uuid4()),
            "items": [{"note_id": note_id, "fields": {"back": "Bridge edit"}}],
        },
        headers={"Authorization": f"Bearer {read_token}"},
    )
    assert denied.status_code == 403
    allowed = client.post(
        "/v1/bridge/update-proposals",
        json={
            "client_request_id": str(uuid4()),
            "items": [{"note_id": note_id, "fields": {"back": "Bridge edit"}}],
        },
        headers={"Authorization": f"Bearer {propose_token}"},
    )
    assert allowed.status_code == 201, allowed.text
    assert allowed.json()["kind"] == "update_fields"

