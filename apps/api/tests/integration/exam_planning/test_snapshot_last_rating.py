"""The optimizer snapshot carries the latest learning-card rating."""

from __future__ import annotations

from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_exam_optimizer import CardState, Rating

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer import build_memory_snapshot


def _card(client: TestClient) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Learning card", "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    return UUID(note.json()["cards"][0]["card_id"])


def test_snapshot_populates_last_rating_for_learning_cards(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _card(client)
    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(card_id), "rating": 1},
    )
    assert reviewed.status_code == 200, reviewed.text

    snapshot = build_memory_snapshot(
        context.session_factory,
        context.local_profile_id(),
        now=context.clock.now_utc(),
    )

    card = next(
        item for item in snapshot.cards if item.card_id == str(card_id)
    )
    assert card.state is CardState.LEARNING
    assert card.last_rating is Rating.AGAIN
