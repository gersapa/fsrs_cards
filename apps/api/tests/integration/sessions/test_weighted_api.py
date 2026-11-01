"""HTTP weighted-session start and validation."""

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


def _deck(content: ContentService, user: object, name: str):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=preset_id,
    )


def _due_review(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
        ),
    )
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
                due=NOW - timedelta(hours=1),
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def test_weighted_session_api(
    context: AppContext,
    content: ContentService,
    user: object,
    client: TestClient,
) -> None:
    deck_a = _deck(content, user, "A")
    deck_b = _deck(content, user, "B")
    for index in range(6):
        _due_review(context, content, user, deck_a.id, f"A{index}")
        _due_review(context, content, user, deck_b.id, f"B{index}")

    started = client.post(
        "/v1/sessions",
        json={
            "mode": "weighted",
            "target_count": 6,
            "scope": {"deck_ids": [str(deck_a.id), str(deck_b.id)]},
            "weights": {str(deck_a.id): 500, str(deck_b.id): 500},
            "settings": {"randomization_mode": "off"},
            "seed": 4,
        },
    )
    assert started.status_code == 201, started.text
    state = started.json()
    assert state["session"]["mode"] == "weighted"
    assert state["counts"]["planned"] == 6
    assert state["session"]["coverage"]["allocated"] == 6
    assert {
        item["deck_id"]: item["allocated"]
        for item in state["session"]["coverage"]["decks"]
    } == {str(deck_a.id): 3, str(deck_b.id): 3}
    assert all(item["source_kind"] == "weighted" for item in state["items"])

    invalid = client.post(
        "/v1/sessions",
        json={
            "mode": "weighted",
            "target_count": 6,
            "scope": {"deck_ids": [str(deck_a.id)]},
            "weights": {str(deck_a.id): 0},
        },
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"

    no_target = client.post(
        "/v1/sessions",
        json={
            "mode": "weighted",
            "scope": {"deck_ids": [str(deck_a.id)]},
            "weights": {str(deck_a.id): 100},
        },
    )
    assert no_target.status_code == 422
