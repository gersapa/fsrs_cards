"""Same-day card skip: order-only deferral until N other grades today."""

from __future__ import annotations

from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import card_skips, cards
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs


def _create_basic(client: TestClient, front: str) -> str:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()["cards"][0]["card_id"]


def _queue_ids(client: TestClient) -> list[str]:
    response = client.get("/v1/review/queue")
    assert response.status_code == 200, response.text
    return [item["card_id"] for item in response.json()["items"]]


def _card_row(context: AppContext, card_id: str) -> dict[str, object]:
    with context.session_factory() as session:
        return dict(
            session.execute(
                select(
                    cards.c.state,
                    cards.c.due,
                    cards.c.reps,
                    cards.c.stability,
                    cards.c.difficulty,
                ).where(cards.c.card_id == UUID(card_id))
            )
            .mappings()
            .one()
        )


def test_skip_hides_card_until_n_other_grades_today(
    client: TestClient,
    context: AppContext,
) -> None:
    first = _create_basic(client, "First")
    second = _create_basic(client, "Second")
    third = _create_basic(client, "Third")
    before = _card_row(context, first)

    skipped = client.post(f"/v1/cards/{first}/skip", json={"count": 1})
    assert skipped.status_code == 204, skipped.text
    assert sorted(_queue_ids(client)) == sorted([second, third])
    # Skipping is order-only: no scheduling field and no review log changes.
    assert _card_row(context, first) == before
    with context.session_factory() as session:
        assert session.execute(select(review_logs)).first() is None

    graded = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": second, "rating": 3},
    )
    assert graded.status_code == 200, graded.text
    assert first in _queue_ids(client)


def test_skip_expires_on_the_next_study_day_and_keeps_due(
    client: TestClient,
    context: AppContext,
) -> None:
    first = _create_basic(client, "First")
    before = _card_row(context, first)
    assert client.post(f"/v1/cards/{first}/skip", json={"count": 10}).status_code == 204
    assert first not in _queue_ids(client)

    with context.session_factory() as session:
        session.execute(
            update(card_skips)
            .where(card_skips.c.card_id == UUID(first))
            .values(study_day="2000-01-01")
        )
        session.commit()

    assert _queue_ids(client) == [first]
    assert _card_row(context, first) == before


def test_skip_count_bounds(client: TestClient) -> None:
    first = _create_basic(client, "First")
    assert client.post(f"/v1/cards/{first}/skip", json={"count": 0}).status_code == 422
    assert (
        client.post(f"/v1/cards/{first}/skip", json={"count": 1001}).status_code
        == 422
    )
    assert client.post(f"/v1/cards/{first}/skip", json={"count": 1000}).status_code == 204


def test_session_keeps_skipped_item_planned_until_threshold(
    client: TestClient,
) -> None:
    first = _create_basic(client, "First")
    second = _create_basic(client, "Second")
    third = _create_basic(client, "Third")
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 11},
    )
    assert started.status_code == 201, started.text
    state = started.json()
    session_id = state["session"]["session_id"]
    next_item = next(
        item for item in state["items"] if item["item_id"] == state["next_item_id"]
    )
    next_id = next_item["card_id"]
    assert next_id in {first, second, third}
    other = next(card for card in (first, second, third) if card != next_id)

    assert (
        client.post(f"/v1/cards/{next_id}/skip", json={"count": 1}).status_code
        == 204
    )
    after_skip = client.get(f"/v1/sessions/{session_id}").json()
    assert after_skip["next_item_id"] != next_item["item_id"]
    skipped_item = next(
        item for item in after_skip["items"] if item["card_id"] == next_id
    )
    assert skipped_item["status"] == "planned"

    graded = client.post(
        "/v1/reviews?include=delta",
        json={"session_id": session_id, "card_id": other, "rating": 3},
    )
    assert graded.status_code == 200, graded.text
    delta = graded.json()["delta"]
    assert delta["next_item"]["card_id"] == next_id
    resumed = client.get(f"/v1/sessions/{session_id}").json()
    assert resumed["next_item_id"] == next_item["item_id"]
