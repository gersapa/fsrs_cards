"""Anki's limits-start-from-top rule (DO-4)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.errors import DailyLimitExceeded
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.errors import EmptySessionScope
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _default_deck(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _new_deck(
    content: ContentService,
    user: object,
    name: str,
    *,
    parent_id: UUID | None = None,
) -> UUID:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=preset_id,
        parent_id=parent_id,
    ).id


def _note(content: ContentService, user: object, deck_id: UUID, front: str):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
        ),
    )


def _to_review(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = _note(content, user, deck_id, front)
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
                lapses=0,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _set_preset_new(content: ContentService, user: object, value: int) -> UUID:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=value,
        reviews_per_day=value,
    )
    return preset.id


def _set_switch(content: ContentService, user: object, preset_id: UUID, on: bool) -> None:
    options = content.get_preset_options(user, preset_id)  # type: ignore[arg-type]
    content.update_preset_options(
        user,  # type: ignore[arg-type]
        preset_id,
        expected_version=options.version,
        limits_start_from_top=on,
    )


def _deck_limit(
    content: ContentService,
    user: object,
    deck_id: UUID,
    value: int,
) -> None:
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck_id,
        new_per_day=value,
        change_new_per_day=True,
        reviews_per_day=value,
        change_reviews_per_day=True,
    )


def _start(
    sessions: SessionService,
    user: object,
    *,
    scope: SessionScope,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope,
            settings=DETERMINISTIC,
            seed=42,
        ),
    )


def test_parent_limit_caps_the_subtree_total(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _set_preset_new(content, user, 5)
    parent = _default_deck(content, user)
    left = _new_deck(content, user, "Left", parent_id=parent)
    right = _new_deck(content, user, "Right", parent_id=parent)
    _deck_limit(content, user, parent, 2)
    _deck_limit(content, user, left, 1)
    _deck_limit(content, user, right, 1)
    for index in range(3):
        _note(content, user, left, f"L{index}")
        _note(content, user, right, f"R{index}")

    state = _start(sessions, user, scope=SessionScope(deck_ids=(parent,)))

    # Parent pool 2, and each subdeck still caps its own share at 1.
    assert state.session.coverage_json["new"] == 2


def test_subdeck_ignores_ancestor_limits_when_switch_is_off(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _set_preset_new(content, user, 5)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 1)
    for index in range(3):
        _note(content, user, child, f"C{index}")

    state = _start(sessions, user, scope=SessionScope(deck_ids=(child,)))

    assert state.session.coverage_json["new"] == 3


def test_subdeck_obeys_ancestor_limits_when_switch_is_on(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 1)
    for index in range(3):
        _note(content, user, child, f"C{index}")

    state = _start(sessions, user, scope=SessionScope(deck_ids=(child,)))

    assert state.session.coverage_json["new"] == 1


def test_minimum_along_the_whole_ancestor_chain(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    root = _default_deck(content, user)
    middle = _new_deck(content, user, "Middle", parent_id=root)
    leaf = _new_deck(content, user, "Leaf", parent_id=middle)
    _deck_limit(content, user, root, 1)
    _deck_limit(content, user, middle, 2)
    _deck_limit(content, user, leaf, 5)
    for index in range(3):
        _note(content, user, leaf, f"L{index}")

    state = _start(sessions, user, scope=SessionScope(deck_ids=(leaf,)))

    assert state.session.coverage_json["new"] == 1


def test_ancestor_today_override_zero_blocks_the_subdeck(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    content.set_deck_today_limits(
        user,  # type: ignore[arg-type]
        parent,
        new_per_day=0,
        reviews_per_day=None,
    )
    _note(content, user, child, "C0")

    with pytest.raises(EmptySessionScope):
        _start(sessions, user, scope=SessionScope(deck_ids=(child,)))


def test_review_limits_also_start_from_top(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 1)
    _to_review(context, content, user, child, "R0")
    _to_review(context, content, user, child, "R1")

    state = _start(sessions, user, scope=SessionScope(deck_ids=(child,)))

    assert state.session.coverage_json["review"] == 1


def test_multi_deck_scope_keeps_per_deck_limits(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 1)
    for index in range(3):
        _note(content, user, parent, f"P{index}")
        _note(content, user, child, f"C{index}")

    state = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(parent, child)),
    )

    # No single top deck: parent 1 (its own cards) + child's 3.
    assert state.session.coverage_json["new"] == 4


def test_include_subdecks_false_skips_the_selected_pool(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 2)
    _deck_limit(content, user, child, 1)
    child_card = _note(content, user, child, "C0").cards[0].card.id
    for index in range(2):
        _note(content, user, parent, f"P{index}")
    # Use the child's slot today so a selected-deck pool would shrink P.
    context.review_service.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=None, card_id=child_card, rating=3),
    )

    queue = sessions.stream_queue(
        user,  # type: ignore[arg-type]
        SessionScope(deck_ids=(parent,), include_subdecks=False),
    )

    assert queue.counts.new == 2


def test_subtree_usage_counts_against_the_parent_pool(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _set_preset_new(content, user, 5)
    parent = _default_deck(content, user)
    left = _new_deck(content, user, "Left", parent_id=parent)
    right = _new_deck(content, user, "Right", parent_id=parent)
    _deck_limit(content, user, parent, 2)
    _deck_limit(content, user, left, 1)
    _deck_limit(content, user, right, 1)
    left_card = _note(content, user, left, "L0").cards[0].card.id
    _note(content, user, right, "R0")
    context.review_service.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=None, card_id=left_card, rating=3),
    )

    queue = sessions.stream_queue(
        user,  # type: ignore[arg-type]
        SessionScope(deck_ids=(parent,)),
    )

    # Parent pool 2 already used 1 from the left child; only the right card fits.
    assert queue.counts.new == 1


def test_claim_rejects_past_an_ancestor_pool(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = _set_preset_new(content, user, 5)
    _set_switch(content, user, preset_id, on=True)
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent)
    _deck_limit(content, user, parent, 1)
    cards = [
        _note(content, user, child, f"C{index}").cards[0].card.id
        for index in range(3)
    ]

    state = _start(sessions, user, scope=SessionScope(deck_ids=(child,)))
    item = state.next_item
    assert item is not None
    extra = next(card_id for card_id in cards if card_id != item.card.id)
    context.review_service.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )

    with pytest.raises(DailyLimitExceeded):
        context.review_service.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(session_id=None, card_id=extra, rating=3),
        )
