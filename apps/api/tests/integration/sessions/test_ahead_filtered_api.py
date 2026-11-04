"""HTTP ahead and filtered flows."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="API ahead",
        preset_id=preset_id,
    )


def _basic(content: ContentService, user: object, deck_id: UUID, front: str):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
        ),
    )


def _future_review(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = _basic(content, user, deck_id, front)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(
                card,
                state=State.REVIEW,
                step=None,
                stability=10.0,
                difficulty=5.0,
                due=NOW + timedelta(days=1),
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def test_ahead_start_add_and_review_api(
    context: AppContext,
    content: ContentService,
    user: object,
    client: TestClient,
) -> None:
    deck = _deck(content, user)
    card_id = _future_review(context, content, user, deck.id, "Ahead API")

    started = client.post(
        "/v1/sessions",
        json={
            "mode": "normal",
            "allow_ahead": True,
            "start_ahead": True,
            "ahead_horizon_days": 2,
            "scope": {"deck_ids": [str(deck.id)]},
            "settings": {"randomization_mode": "off"},
            "seed": 8,
        },
    )
    assert started.status_code == 201, started.text
    state = started.json()
    assert state["session"]["allow_ahead"] is True
    assert state["counts"]["planned"] == 1
    assert state["items"][0]["source_kind"] == "ahead"
    assert state["items"][0]["card_id"] == str(card_id)
    assert state["session"]["coverage"]["ahead"] == 1

    empty = client.post(
        f"/v1/sessions/{state['session']['session_id']}/ahead",
        json={"horizon_days": 2},
    )
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "empty_ahead_horizon"

    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": state["session"]["session_id"],
            "card_id": str(card_id),
            "rating": 3,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    session = reviewed.json()["session"]
    item = next(
        item for item in session["items"] if item["card_id"] == str(card_id)
    )
    assert item["status"] == "reviewed"
    assert item["source_kind"] == "ahead"

    stats = client.get("/v1/stats/summary")
    assert stats.status_code == 200
    assert stats.json()["kind_breakdown"].get("ahead") == 1


def test_filtered_start_api(
    context: AppContext,
    content: ContentService,
    user: object,
    client: TestClient,
) -> None:
    deck = _deck(content, user)
    new_card = _basic(content, user, deck.id, "New").cards[0].card.id
    future = _future_review(context, content, user, deck.id, "Future")

    without_new = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {"deck_ids": [str(deck.id)], "include_new": False},
            "settings": {"randomization_mode": "off"},
            "seed": 9,
        },
    )
    assert without_new.status_code == 201, without_new.text
    selected = {item["card_id"] for item in without_new.json()["items"]}
    assert str(future) in selected
    assert str(new_card) not in selected
    assert without_new.json()["session"]["mode"] == "filtered"

    with_new = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {"deck_ids": [str(deck.id)], "include_new": True},
            "settings": {"randomization_mode": "off"},
            "seed": 9,
        },
    )
    assert with_new.status_code == 201, with_new.text
    selected = {item["card_id"] for item in with_new.json()["items"]}
    assert str(new_card) in selected
    assert str(future) in selected
    assert all(item["source_kind"] == "filtered" for item in with_new.json()["items"])

    # ADR 0016: an omitted include_new toggle excludes NEW cards in a
    # filtered set even though the scope's general default includes them.
    default_new = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {"deck_ids": [str(deck.id)]},
            "settings": {"randomization_mode": "off"},
            "seed": 9,
        },
    )
    assert default_new.status_code == 201, default_new.text
    selected = {item["card_id"] for item in default_new.json()["items"]}
    assert str(new_card) not in selected
    assert str(future) in selected

    invalid = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {"deck_ids": [str(deck.id)]},
            "allow_ahead": True,
        },
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"
