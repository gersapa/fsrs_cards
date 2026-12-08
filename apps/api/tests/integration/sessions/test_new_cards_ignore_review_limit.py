"""New cards ignore review limit switch (DO-3)."""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import UserId
from sqlalchemy import update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import cards
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.errors import EmptySessionScope
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")


def _deck_id(content: ContentService, user: UserId) -> UUID:
    return content.list_decks(user)[0].id


def _basic(
    content: ContentService,
    user: UserId,
    *,
    front: str,
    deck_id: UUID | None = None,
):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(content, user),
            fields={"front": front, "back": "A"},
        ),
    )


def _set_limits(
    content: ContentService,
    user: UserId,
    *,
    new_per_day: int,
    reviews_per_day: int,
) -> UUID:
    preset = content.list_presets(user)[0]
    content.update_preset(
        user,
        preset.id,
        expected_version=preset.version,
        new_per_day=new_per_day,
        reviews_per_day=reviews_per_day,
    )
    return preset.id


def _set_switch(
    content: ContentService,
    user: UserId,
    preset_id: UUID,
    *,
    ignore: bool,
) -> None:
    options = content.get_preset_options(user, preset_id)
    content.update_preset_options(
        user,
        preset_id,
        expected_version=options.version,
        new_cards_ignore_review_limit=ignore,
    )


def _review_card(
    context: AppContext,
    content: ContentService,
    user: UserId,
    *,
    front: str,
) -> UUID:
    note = _basic(content, user, front=front)
    card_id = note.cards[0].card.id
    now = context.clock.now_utc()
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(
                cards.c.user_id == user,
                cards.c.card_id == card_id,
            )
            .values(
                state=State.REVIEW.value,
                step=None,
                due=now,
                last_review=now - timedelta(days=10),
                stability=10.0,
                difficulty=5.0,
                reps=5,
                lapses=0,
            )
        )
        session.commit()
    return card_id


def _grade(
    context: AppContext,
    user: UserId,
    card_id: UUID,
) -> None:
    context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=None,
            card_id=card_id,
            rating=3,
        ),
    )


def test_switch_on_keeps_new_cards_independent(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    _set_limits(content, user, new_per_day=5, reviews_per_day=0)
    _basic(content, user, front="one")
    _basic(content, user, front="two")

    stream = sessions.stream_queue(user, SessionScope())

    assert stream.counts.new == 2


def test_switch_off_hides_new_cards_when_reviews_are_exhausted(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    preset_id = _set_limits(content, user, new_per_day=5, reviews_per_day=0)
    _set_switch(content, user, preset_id, ignore=False)
    _basic(content, user, front="one")
    _basic(content, user, front="two")

    stream = sessions.stream_queue(user, SessionScope())

    assert stream.counts.new == 0


def test_switch_off_caps_new_cards_at_remaining_reviews(
    context: AppContext,
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    preset_id = _set_limits(content, user, new_per_day=5, reviews_per_day=2)
    _set_switch(content, user, preset_id, ignore=False)
    _grade(context, user, _review_card(context, content, user, front="review"))
    _basic(content, user, front="one")
    _basic(content, user, front="two")

    stream = sessions.stream_queue(user, SessionScope())

    assert stream.counts.new == 1


def test_switch_off_honors_today_only_review_limit(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    preset_id = _set_limits(content, user, new_per_day=5, reviews_per_day=10)
    _set_switch(content, user, preset_id, ignore=False)
    content.set_deck_today_limits(
        user,
        _deck_id(content, user),
        new_per_day=None,
        reviews_per_day=0,
    )
    _basic(content, user, front="one")

    stream = sessions.stream_queue(user, SessionScope())

    assert stream.counts.new == 0


def test_started_session_uses_the_same_cap(
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    preset_id = _set_limits(content, user, new_per_day=5, reviews_per_day=0)
    _set_switch(content, user, preset_id, ignore=False)
    _basic(content, user, front="one")
    _basic(content, user, front="two")

    with pytest.raises(EmptySessionScope):
        sessions.start_session(
            user,
            StartSessionCommand(
                scope=SessionScope(),
                settings=DETERMINISTIC,
                seed=42,
            ),
        )


def test_switch_off_does_not_block_grading_planned_new_cards(
    context: AppContext,
    content: ContentService,
    user: UserId,
    sessions: SessionService,
) -> None:
    """The cap is planning-time; a planned new card still grades normally."""
    preset_id = _set_limits(content, user, new_per_day=5, reviews_per_day=1)
    _set_switch(content, user, preset_id, ignore=False)
    _basic(content, user, front="one")

    state = sessions.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(),
            settings=DETERMINISTIC,
            seed=42,
        ),
    )
    assert state.counts.planned == 1
    item = state.next_item
    assert item is not None

    submitted = context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )

    assert submitted.result is not None
