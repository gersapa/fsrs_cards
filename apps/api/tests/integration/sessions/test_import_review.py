"""CSV-imported questions enter a normal session and can be reviewed."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_imported_question_is_reviewable(client: TestClient) -> None:
    preset = client.get("/v1/presets").json()[0]
    deck = client.post(
        "/v1/decks",
        json={"name": "Imported questions", "preset_id": preset["preset_id"]},
    )
    assert deck.status_code == 201, deck.text
    deck_id = deck.json()["deck_id"]

    imported = client.post(
        "/v1/import/csv",
        json={
            "content": (
                "front\tback\ttags\tpriority\n"
                "What is ATP?\tAdenosine triphosphate\tbiology\t3\n"
                "What is 7 x 8?\t56\tmath\t2\n"
            ),
            "note_type": "basic",
            "deck_id": deck_id,
            "field_columns": [0, 1],
            "delimiter": "\t",
            "tags_column": 2,
            "priority_column": 3,
        },
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()["added"] == 2
    assert imported.json()["errors"] == []

    session = client.post(
        "/v1/sessions",
        json={
            "mode": "normal",
            "scope": {"deck_ids": [deck_id], "include_new": True},
            "settings": {
                "category_order": "learning_review_new",
                "within_category_order": "importance_first",
                "randomization_mode": "off",
                "exploration_percent": 0,
            },
            "seed": 7,
        },
    )
    assert session.status_code == 201, session.text
    state = session.json()
    item = next(
        item
        for item in state["items"]
        if item["content"]["question"] == "What is ATP?"
    )
    assert state["counts"]["planned"] == 2

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": state["session"]["session_id"],
            "card_id": item["card_id"],
            "rating": 3,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    after = reviewed.json()
    assert after["session"]["counts"]["reviewed"] == 1
    assert after["review"]["card_id"] == item["card_id"]

    history = client.get(f"/v1/cards/{item['card_id']}/history")
    assert history.status_code == 200
    logs = history.json()
    assert len(logs) == 1
    assert logs[0]["rating"] == 3
