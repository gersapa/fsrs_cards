"""Read-only card content preview used by Quick Find."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _create_basic(client: TestClient, front: str = "Preview question") -> str:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Preview answer"},
        },
    )
    assert created.status_code == 201, created.text
    return created.json()["cards"][0]["card_id"]


def _content(client: TestClient, card_id: str) -> dict:
    response = client.get(f"/v1/review/cards/{card_id}/content")
    assert response.status_code == 200, response.text
    return response.json()


def test_content_is_available_while_suspended_and_buried(
    client: TestClient,
) -> None:
    card_id = _create_basic(client)
    assert _content(client, card_id)["question"] == "Preview question"

    suspended = client.post(f"/v1/cards/{card_id}/suspend")
    assert suspended.status_code == 204, suspended.text
    assert _content(client, card_id)["question"] == "Preview question"

    unsuspended = client.delete(f"/v1/cards/{card_id}/suspend")
    assert unsuspended.status_code == 204, unsuspended.text
    buried = client.post(f"/v1/cards/{card_id}/bury")
    assert buried.status_code == 204, buried.text
    assert _content(client, card_id)["question"] == "Preview question"


def test_content_of_a_deleted_card_is_not_found(client: TestClient) -> None:
    card_id = _create_basic(client, "Deleted preview question")
    deleted = client.delete(f"/v1/cards/{card_id}")
    assert deleted.status_code == 204, deleted.text

    response = client.get(f"/v1/review/cards/{card_id}/content")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
