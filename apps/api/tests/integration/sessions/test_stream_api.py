"""HTTP contract for the sessionless review stream (ADR 0045, Slice 13)."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _deck(client: TestClient) -> dict:
    return client.get("/v1/decks").json()[0]


def _create_basic(
    client: TestClient,
    front: str = "Question",
    *,
    deck_id: str | None = None,
) -> dict:
    deck = _deck(client)
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck_id or deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def test_review_queue_and_sessionless_submit(client: TestClient) -> None:
    note = _create_basic(client, "Stream question")
    card_id = note["cards"][0]["card_id"]

    queue = client.get("/v1/review/queue")
    assert queue.status_code == 200, queue.text
    body = queue.json()
    assert body["counts"] == {"learning": 0, "review": 0, "new": 1, "total": 1}
    assert body["items"][0]["card_id"] == card_id
    assert body["items"][0]["category"] == "new"
    assert body["items"][0]["content"]["question"] == "Stream question"
    assert body["items"][0]["content"]["note_type"] == "basic"
    assert body["items"][0]["importance_tier"] == "c"
    assert body["items"][0]["importance_value"] == 2.0
    assert "as_of" in body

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
    assert reviewed.json()["session"] is None
    assert reviewed.json()["review"]["log_id"] == log_id
    assert client.get("/v1/sessions").json() == []

    stats = client.get("/v1/stats/summary")
    assert stats.status_code == 200, stats.text
    assert stats.json()["kind_breakdown"] == {"normal": 1}


def test_review_queue_scopes_to_a_deck_and_can_exclude_new(
    client: TestClient,
) -> None:
    default = _deck(client)
    other = client.post(
        "/v1/decks",
        json={"name": "Stream deck", "preset_id": default["preset_id"]},
    )
    assert other.status_code == 201, other.text
    other_deck = other.json()
    _create_basic(client, "In default")
    note = _create_basic(client, "In other", deck_id=other_deck["deck_id"])

    scoped = client.get(f"/v1/review/queue?deck_id={other_deck['deck_id']}")
    assert scoped.status_code == 200, scoped.text
    assert [item["card_id"] for item in scoped.json()["items"]] == [
        note["cards"][0]["card_id"]
    ]

    without_new = client.get(
        f"/v1/review/queue?deck_id={other_deck['deck_id']}&include_new=false"
    )
    assert without_new.status_code == 200, without_new.text
    assert without_new.json()["items"] == []
    assert without_new.json()["counts"]["total"] == 0


def test_sessionless_submit_rejects_suspended_and_deleted_cards(
    client: TestClient,
) -> None:
    suspended = _create_basic(client, "Suspend me")
    suspended_card = suspended["cards"][0]["card_id"]
    assert (
        client.post(f"/v1/cards/{suspended_card}/suspend").status_code == 204
    )
    response = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": suspended_card, "rating": 3},
    )
    assert response.status_code == 409, response.text
    assert response.json()["error"]["code"] == "card_suspended"

    deleted = _create_basic(client, "Delete me")
    deleted_card = deleted["cards"][0]["card_id"]
    assert client.delete(f"/v1/cards/{deleted_card}").status_code == 204
    response = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": deleted_card, "rating": 3},
    )
    assert response.status_code == 404, response.text
    assert response.json()["error"]["code"] == "not_found"


def test_sessionless_submit_is_idempotent(client: TestClient) -> None:
    note = _create_basic(client, "Retry me")
    card_id = note["cards"][0]["card_id"]
    payload = {
        "session_id": None,
        "card_id": card_id,
        "rating": 3,
        "review_log_id": str(uuid4()),
    }

    first = client.post("/v1/reviews", json=payload)
    second = client.post("/v1/reviews", json=payload)

    assert first.status_code == second.status_code == 200
    assert first.json()["review"]["log_id"] == second.json()["review"]["log_id"]
    history = client.get(f"/v1/cards/{card_id}/history")
    assert history.status_code == 200
    assert len(history.json()) == 1


def test_missing_session_still_fails_the_membership_gate(
    client: TestClient,
) -> None:
    note = _create_basic(client, "Membership")
    response = client.post(
        "/v1/reviews",
        json={
            "session_id": str(uuid4()),
            "card_id": note["cards"][0]["card_id"],
            "rating": 3,
        },
    )
    assert response.status_code == 404, response.text
    assert response.json()["error"]["code"] == "not_found"


def test_sessionless_multiple_choice_presentation_and_review(
    client: TestClient,
) -> None:
    deck = _deck(client)
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "choice_3": "6",
                "correct": "a",
            },
        },
    )
    assert note.status_code == 201, note.text
    card_id = note.json()["cards"][0]["card_id"]

    stream = client.get("/v1/review/queue")
    assert stream.status_code == 200, stream.text
    item = next(
        entry for entry in stream.json()["items"] if entry["card_id"] == card_id
    )
    content = item["content"]
    assert [segment["kind"] for segment in content["front_segments"]] == [
        "text",
        "choices",
    ]
    assert [segment["kind"] for segment in content["answer_segments"]] == [
        "text",
        "choices",
        "text",
        "correct_answers",
        "text",
    ]
    assert content["answer"] == ""
    assert content["allows_multiple_correct"] is False
    assert content["multiple_correct_answers"] is False
    assert all(option["is_correct"] is None for option in content["options"])

    served = client.post(
        "/v1/presentations",
        json={"card_id": card_id, "session_id": None},
    )
    assert served.status_code == 201, served.text
    presentation = served.json()
    correct = next(
        option["option_id"]
        for option in presentation["options"]
        if option["text"] == "2"
    )
    answered = client.post(
        f"/v1/presentations/{presentation['presentation_id']}/answer",
        json={"selected_option_id": correct},
    )
    assert answered.status_code == 200, answered.text
    assert answered.json()["is_correct"] is True

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": card_id,
            "rating": 3,
            "presentation_id": presentation["presentation_id"],
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["session"] is None

    linked = client.get(f"/v1/presentations/{presentation['presentation_id']}")
    assert linked.status_code == 200
    assert linked.json()["review_log_id"] == reviewed.json()["review"]["log_id"]


def test_multiple_choice_control_is_chosen_per_card(client: TestClient) -> None:
    """A multi-capable type still shows radios for a one-answer note."""
    note_types = client.get("/v1/note-types").json()
    multiple_choice = next(
        entry for entry in note_types if entry["key"] == "multiple_choice"
    )
    enabled = client.put(
        f"/v1/note-types/{multiple_choice['note_type_id']}/options",
        json={"allows_multiple_correct": True},
    )
    assert enabled.status_code == 200, enabled.text

    deck = _deck(client)

    def create(front: str, correct: str) -> str:
        created = client.post(
            "/v1/notes",
            json={
                "note_type": "multiple_choice",
                "deck_id": deck["deck_id"],
                "fields": {
                    "front": front,
                    "choice_1": "First",
                    "choice_2": "Second",
                    "correct": correct,
                },
            },
        )
        assert created.status_code == 201, created.text
        return created.json()["cards"][0]["card_id"]

    single_card = create("Single answer", "a")
    multi_card = create("Two answers", "a,b")

    queue = client.get("/v1/review/queue")
    assert queue.status_code == 200, queue.text
    contents = {
        entry["card_id"]: entry["content"] for entry in queue.json()["items"]
    }
    single_content = contents[single_card]
    multi_content = contents[multi_card]
    # The type permission is exposed unchanged...
    assert single_content["allows_multiple_correct"] is True
    assert multi_content["allows_multiple_correct"] is True
    # ...while the control follows this card's correct set.
    assert single_content["multiple_correct_answers"] is False
    assert multi_content["multiple_correct_answers"] is True
