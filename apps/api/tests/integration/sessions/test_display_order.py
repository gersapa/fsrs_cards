"""Deck preset display order drives single-deck queues (ADR 0026)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand, Deck
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: UserId) -> Deck:
    return content.list_decks(user)[0]


def _basic(
    content: ContentService,
    user: UserId,
    *,
    front: str,
    deck_id: UUID,
):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
        ),
    )


def _as_review(
    context: AppContext,
    content: ContentService,
    user: UserId,
    *,
    front: str,
    deck_id: UUID,
) -> UUID:
    note = _basic(content, user, front=front, deck_id=deck_id)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        uow.cards.save(
            user,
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


def _set_display_order(
    content: ContentService,
    user: UserId,
    preset_id: UUID,
    **changes: str,
) -> None:
    options = content.get_preset_options(user, preset_id)
    content.update_preset_options(
        user,
        preset_id,
        expected_version=options.version,
        **changes,
    )


def test_single_deck_stream_uses_preset_display_order(
    context: AppContext,
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    deck_id = deck.id
    _as_review(context, content, user, front="review", deck_id=deck_id)
    _basic(content, user, front="new", deck_id=deck_id)
    _set_display_order(
        content,
        user,
        deck.preset_id,
        new_review_order="before",
    )

    stream = sessions.stream_queue(
        user,
        SessionScope(deck_ids=(deck_id,)),
        now=NOW,
    )

    assert [item.category for item in stream.items] == ["new", "review"]


def test_multi_deck_scope_keeps_legacy_order(
    content: ContentService,
    context: AppContext,
    user: UserId,
    sessions: SessionService,
) -> None:
    first = _deck(content, user)
    second = content.create_deck(
        user,
        name="Second",
        preset_id=first.preset_id,
    )
    _as_review(context, content, user, front="review", deck_id=first.id)
    _basic(content, user, front="new", deck_id=first.id)
    _set_display_order(
        content,
        user,
        first.preset_id,
        new_review_order="before",
    )

    stream = sessions.stream_queue(
        user,
        SessionScope(deck_ids=(first.id, second.id)),
        now=NOW,
    )

    assert [item.category for item in stream.items] == ["review", "new"]


def test_started_session_stores_resolved_display_order(
    context: AppContext,
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    _as_review(context, content, user, front="review", deck_id=deck.id)
    _set_display_order(
        content,
        user,
        deck.preset_id,
        new_review_order="before",
        review_sort_order="ascending_intervals",
    )

    state = sessions.start_session(
        user,
        StartSessionCommand(scope=SessionScope(deck_ids=(deck.id,))),
    )

    display = state.session.settings.display_order
    assert display is not None
    assert display.new_review_order == "before"
    assert display.review_sort_order == "ascending_intervals"


def test_new_gather_order_decides_the_allowance(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    first = _basic(content, user, front="first", deck_id=deck.id)
    second = _basic(content, user, front="second", deck_id=deck.id)
    _set_display_order(
        content,
        user,
        deck.preset_id,
        new_gather_order="ascending_position",
    )

    state = sessions.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(new_limit=1),
        ),
    )

    assert [item.card.id for item in state.items] == [first.cards[0].card.id]
    assert second.cards[0].card.id not in {
        item.card.id for item in state.items
    }


def test_new_gather_order_descending_picks_the_latest(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    _basic(content, user, front="first", deck_id=deck.id)
    second = _basic(content, user, front="second", deck_id=deck.id)
    _set_display_order(
        content,
        user,
        deck.preset_id,
        new_gather_order="descending_position",
    )

    state = sessions.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(new_limit=1),
        ),
    )

    assert [item.card.id for item in state.items] == [second.cards[0].card.id]
