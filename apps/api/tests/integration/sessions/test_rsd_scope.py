"""Sessions honour an RSD scope exactly like the Browser table."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CardFilter, CreateNoteCommand
from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.content.service import ContentService

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: UserId) -> UUID:
    preset_id = content.list_decks(user)[0].preset_id
    return content.create_deck(user, name="RSD scope", preset_id=preset_id).id


def _basic(
    content: ContentService,
    user: UserId,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
        ),
    )
    return note.cards[0].card.id


def _studied(
    context: AppContext,
    content: ContentService,
    user: UserId,
    deck_id: UUID,
    front: str,
    *,
    stability: float,
    last_review_days: int,
) -> UUID:
    card_id = _basic(content, user, deck_id, front)
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        uow.cards.save(
            user,
            replace(
                card,
                state=State.REVIEW,
                step=None,
                stability=stability,
                difficulty=5.0,
                due=NOW + timedelta(days=1),
                last_review=NOW - timedelta(days=last_review_days),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _start(
    client: TestClient,
    *,
    deck_id: UUID,
    rsd: dict[str, object],
    include_new: bool = False,
) -> set[str]:
    response = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {
                "deck_ids": [str(deck_id)],
                "include_new": include_new,
                "rsd": rsd,
            },
            "settings": {"randomization_mode": "off"},
            "seed": 11,
        },
    )
    assert response.status_code == 201, response.text
    return {item["card_id"] for item in response.json()["items"]}


def test_filtered_session_from_an_rsd_scope_matches_the_browser(
    context: AppContext,
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    deck_id = _deck(content, user)
    _studied(
        context,
        content,
        user,
        deck_id,
        "Strong",
        stability=20.0,
        last_review_days=5,
    )
    _studied(
        context,
        content,
        user,
        deck_id,
        "Weak",
        stability=1.0,
        last_review_days=20,
    )
    target = (NOW + timedelta(days=30)).date()
    rsd = {"target_date": target.isoformat(), "min": 0.5, "mode": "include"}

    browser = client.get(
        "/v1/browser/cards",
        params={
            "query": "",
            "limit": 500,
            "rsd_date": target.isoformat(),
            "rsd_min": 0.5,
        },
    ).json()
    browser_ids = {row["card_id"] for row in browser["items"]}
    session_ids = _start(client, deck_id=deck_id, rsd=rsd)
    assert session_ids == browser_ids


def test_exclude_rsd_matches_new_cards_in_a_session(
    context: AppContext,
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    deck_id = _deck(content, user)
    strong = _studied(
        context,
        content,
        user,
        deck_id,
        "Strong",
        stability=50.0,
        last_review_days=1,
    )
    new_card = _basic(content, user, deck_id, "New")
    target = (NOW + timedelta(days=2)).date()
    rsd = {"target_date": target.isoformat(), "min": 0.5, "mode": "exclude"}
    session_ids = _start(
        client, deck_id=deck_id, rsd=rsd, include_new=True
    )
    assert str(new_card) in session_ids
    assert str(strong) not in session_ids


def test_normal_session_without_rsd_is_unchanged(
    context: AppContext,
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    deck_id = _deck(content, user)
    studied = _studied(
        context,
        content,
        user,
        deck_id,
        "Studied",
        stability=10.0,
        last_review_days=5,
    )
    response = client.post(
        "/v1/sessions",
        json={
            "filtered": True,
            "scope": {"deck_ids": [str(deck_id)], "include_new": False},
            "settings": {"randomization_mode": "off"},
            "seed": 12,
        },
    )
    assert response.status_code == 201, response.text
    assert str(studied) in {
        item["card_id"] for item in response.json()["items"]
    }


def test_scope_card_ids_applies_rsd(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _deck(content, user)
    strong = _studied(
        context,
        content,
        user,
        deck_id,
        "Strong",
        stability=20.0,
        last_review_days=5,
    )
    weak = _studied(
        context,
        content,
        user,
        deck_id,
        "Weak",
        stability=1.0,
        last_review_days=20,
    )
    target = (NOW + timedelta(days=30)).date()
    condition = RsdCondition(
        target_day=target,
        min_fraction=0.8,
        mode="include",
    )
    scoped = set(
        content.scope_card_ids(
            user,
            CardFilter(deck_ids=(deck_id,), rsd=condition),
        )
    )
    assert CardId(strong) in scoped
    assert CardId(weak) not in scoped
