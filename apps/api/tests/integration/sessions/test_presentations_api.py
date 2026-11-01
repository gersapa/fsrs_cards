"""HTTP flow for multiple-choice presentations."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_mc(client: TestClient) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {"prompt": "Which is prime?"},
            "options": [
                {"text": "2", "is_correct": True},
                {"text": "4", "is_correct": False},
                {"text": "6", "is_correct": False},
            ],
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_presentation_serve_answer_and_review(client: TestClient) -> None:
    note = _create_mc(client)
    card_id = note["cards"][0]["card_id"]
    correct_option = next(
        option["option_id"] for option in note["options"] if option["is_correct"]
    )

    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 5},
    )
    assert started.status_code == 201, started.text
    state = started.json()
    session_id = state["session"]["session_id"]

    served = client.post(
        "/v1/presentations",
        json={"card_id": card_id, "session_id": session_id},
    )
    assert served.status_code == 201, served.text
    presentation = served.json()
    assert presentation["question"] == "Which is prime?"
    assert len(presentation["options"]) == 3
    assert all(option["is_correct"] is None for option in presentation["options"])
    assert {option["option_id"] for option in presentation["options"]} == {
        option["option_id"] for option in note["options"]
    }

    invalid = client.post(
        f"/v1/presentations/{presentation['presentation_id']}/answer",
        json={"selected_option_id": str(uuid4())},
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"

    answered = client.post(
        f"/v1/presentations/{presentation['presentation_id']}/answer",
        json={"selected_option_id": correct_option},
    )
    assert answered.status_code == 200, answered.text
    assert answered.json()["is_correct"] is True
    assert answered.json()["selected_option_id"] == correct_option

    fetched = client.get(f"/v1/presentations/{presentation['presentation_id']}")
    assert fetched.status_code == 200
    assert fetched.json()["answered_at"] is not None

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": session_id,
            "card_id": card_id,
            "rating": 3,
            "presentation_id": presentation["presentation_id"],
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    log_id = reviewed.json()["review"]["log_id"]
    stored = client.get(f"/v1/presentations/{presentation['presentation_id']}").json()
    assert stored["review_log_id"] == log_id


def test_presentation_requires_an_active_planned_item(client: TestClient) -> None:
    note = _create_mc(client)
    card_id = note["cards"][0]["card_id"]
    missing = client.post(
        "/v1/presentations",
        json={"card_id": card_id, "session_id": str(uuid4())},
    )
    assert missing.status_code == 404

    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 6},
    )
    session_id = started.json()["session"]["session_id"]
    ended = client.post(f"/v1/sessions/{session_id}/end", json={"reason": "manual"})
    assert ended.status_code == 200
    not_active = client.post(
        "/v1/presentations",
        json={"card_id": card_id, "session_id": session_id},
    )
    assert not_active.status_code == 409
