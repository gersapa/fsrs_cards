"""HTTP and service contracts for assistant proposals and the AI Inbox."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _deck(client: TestClient) -> dict[str, object]:
    return client.get("/v1/decks").json()[0]


def _body(
    deck_id: str,
    *,
    front: str = "What is 2 + 2?",
    back: str = "4",
    note_type: str = "basic",
    tags: list[str] | None = None,
    client_request_id: str | None = None,
) -> dict[str, object]:
    return {
        "client_request_id": client_request_id or str(uuid4()),
        "kind": "create_notes",
        "title": "Draft questions",
        "source_provider": "anthropic",
        "source_model": "claude-opus-5-5",
        "items": [
            {
                "deck_id": deck_id,
                "note_type": note_type,
                "fields": (
                    {"text": front}
                    if note_type == "cloze"
                    else {"front": front, "back": back}
                ),
                "tags": tags or [],
                "label": front,
            }
        ],
    }


def _create(client: TestClient, body: dict[str, object]) -> dict[str, object]:
    response = client.post("/v1/assistant/proposals", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _total(client: TestClient) -> int:
    return int(client.get("/v1/browser/cards").json()["total"])


def test_create_batch_is_pending_and_indexed_by_deck(client: TestClient) -> None:
    deck = _deck(client)
    batch = _create(client, _body(str(deck["deck_id"]), front="Unique question"))
    assert batch["status"] == "pending"
    assert batch["counts"] == {"pending": 1}
    item = batch["items"][0]
    assert item["status"] == "pending"
    assert item["target_deck_id"] == deck["deck_id"]
    assert item["target_note_type_id"] is not None
    assert item["validation"]["ok"] is True
    assert item["validation"]["card_count"] == 1

    summary = client.get("/v1/assistant/inbox/summary").json()
    assert summary["pending_items"] == 1
    assert summary["by_deck"][0]["deck_name"] == deck["name"]
    assert summary["by_deck"][0]["pending_items"] == 1

    listed = client.get(
        "/v1/assistant/proposals",
        params={"status": "pending"},
    ).json()
    assert [row["batch_id"] for row in listed] == [batch["batch_id"]]


def test_unknown_field_needs_fix_and_cannot_be_approved(client: TestClient) -> None:
    deck = _deck(client)
    body = _body(str(deck["deck_id"]))
    body["items"][0]["fields"] = {"nope": "value"}  # type: ignore[index]
    batch = _create(client, body)
    assert batch["status"] == "needs_fix"
    assert batch["items"][0]["status"] == "invalid"
    assert "unknown fields" in batch["items"][0]["validation"]["error"]

    response = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "proposal_conflict"
    assert _total(client) == 0


def test_invalid_cloze_needs_fix(client: TestClient) -> None:
    deck = _deck(client)
    batch = _create(
        client,
        _body(
            str(deck["deck_id"]),
            note_type="cloze",
            front="no deletion here",
        ),
    )
    assert batch["status"] == "needs_fix"
    assert "cloze" in batch["items"][0]["validation"]["error"].lower()


def test_approve_creates_notes_atomically_and_is_idempotent(
    client: TestClient,
) -> None:
    deck = _deck(client)
    body = _body(str(deck["deck_id"]), front="Approved question")
    batch = _create(client, body)
    batch_id = batch["batch_id"]

    first = client.post(f"/v1/assistant/proposals/{batch_id}/approve")
    assert first.status_code == 200, first.text
    approved = first.json()
    assert approved["status"] == "applied"
    assert approved["items"][0]["status"] == "applied"
    note_id = approved["items"][0]["target_note_id"]
    assert note_id is not None
    note = client.get(f"/v1/notes/{note_id}").json()
    assert note["fields"]["front"] == "Approved question"
    assert "ai::generated" in note["tags"]
    assert _total(client) == 1

    second = client.post(f"/v1/assistant/proposals/{batch_id}/approve")
    assert second.status_code == 200
    assert second.json()["items"][0]["target_note_id"] == note_id
    assert _total(client) == 1

    duplicate = _create(client, body)
    assert duplicate["batch_id"] == batch_id
    listed = client.get("/v1/assistant/proposals").json()
    assert len(listed) == 1


def test_approving_a_duplicate_skips_it(client: TestClient) -> None:
    deck = _deck(client)
    existing = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Already here", "back": "Yes"},
            "tags": ["ai::generated"],
        },
    )
    assert existing.status_code == 201, existing.text

    batch = _create(
        client,
        _body(str(deck["deck_id"]), front="Already here", back="Yes"),
    )
    approved = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    ).json()
    assert approved["status"] == "applied"
    item = approved["items"][0]
    assert item["status"] == "skipped"
    assert item["result"]["reason"] == "duplicate"
    assert _total(client) == 1


def test_reject_leaves_no_note(client: TestClient) -> None:
    deck = _deck(client)
    batch = _create(client, _body(str(deck["deck_id"])))
    response = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/reject"
    )
    assert response.status_code == 200
    assert response.json()["status"] == "rejected"
    assert response.json()["items"][0]["status"] == "rejected"
    assert _total(client) == 0


def test_undo_soft_deletes_created_notes(client: TestClient) -> None:
    deck = _deck(client)
    batch = _create(client, _body(str(deck["deck_id"])))
    approved = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/approve"
    ).json()
    note_id = approved["items"][0]["target_note_id"]
    assert _total(client) == 1

    undone = client.post(
        f"/v1/assistant/proposals/{batch['batch_id']}/undo"
    )
    assert undone.status_code == 200
    assert undone.json()["status"] == "undone"
    assert _total(client) == 0
    assert client.get(f"/v1/notes/{note_id}").status_code == 404

    again = client.post(f"/v1/assistant/proposals/{batch['batch_id']}/undo")
    assert again.status_code == 409


def test_batch_limit_is_enforced(client: TestClient) -> None:
    deck = _deck(client)
    body = _body(str(deck["deck_id"]))
    item = body["items"][0]  # type: ignore[index]
    body["items"] = [dict(item) for _ in range(21)]  # type: ignore[index]
    response = client.post("/v1/assistant/proposals", json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "proposal_limit"


def test_summary_groups_two_decks(client: TestClient) -> None:
    parent = _deck(client)
    child_response = client.post(
        "/v1/decks",
        json={
            "name": "Assistant child",
            "preset_id": parent["preset_id"],
            "parent_id": parent["deck_id"],
        },
    )
    assert child_response.status_code == 201, child_response.text
    child = child_response.json()

    _create(client, _body(str(parent["deck_id"]), front="Parent draft"))
    _create(client, _body(str(child["deck_id"]), front="Child draft"))

    summary = client.get("/v1/assistant/inbox/summary").json()
    assert summary["pending_items"] == 2
    assert len(summary["by_deck"]) == 2
    paths = {row["deck_path"] for row in summary["by_deck"]}
    assert "Default" in paths
    assert any(path.endswith("Assistant child") for path in paths)
