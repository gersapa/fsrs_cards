"""Automatic same-note sibling burying after the first grade of a study day (DO-2)."""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import UserId
from sqlalchemy import select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import card_burials, cards
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand


@pytest.fixture
def content(context: AppContext) -> ContentService:
    return context.content_service


@pytest.fixture
def user(context: AppContext, content: ContentService) -> UserId:
    user_id = context.local_profile_id()
    content.ensure_defaults(user_id)
    return user_id


def _default_deck(content: ContentService, user: UserId):
    return content.list_decks(user)[0]


def _reversed_note(content: ContentService, user: UserId):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_default_deck(content, user).id,
            fields={"front": "Front", "back": "Back"},
        ),
    )


def _enable(content: ContentService, user: UserId, **flags: bool) -> None:
    preset_id = _default_deck(content, user).preset_id
    options = content.get_preset_options(user, preset_id)
    content.update_preset_options(
        user,
        preset_id,
        expected_version=options.version,
        **flags,
    )


def _scheduled(
    context: AppContext,
    user: UserId,
    card_ids: dict[UUID, tuple[State, datetime]],
) -> None:
    now = context.clock.now_utc()
    with context.session_factory() as session:
        for card_id, (state, last_review) in card_ids.items():
            session.execute(
                update(cards)
                .where(
                    cards.c.user_id == user,
                    cards.c.card_id == card_id,
                )
                .values(
                    state=state.value,
                    step=None if state is State.REVIEW else 0,
                    due=now,
                    last_review=last_review,
                    stability=30.0 if state is State.REVIEW else 1.0,
                    difficulty=5.0,
                    reps=1,
                    lapses=0,
                )
            )
        session.commit()


def _buried(content: ContentService, user: UserId, card_id: UUID) -> bool:
    return card_id in content.buried_card_ids(user, [card_id])


def _burial(context: AppContext, card_id: UUID) -> tuple[str, UUID | None]:
    with context.session_factory() as session:
        return session.execute(
            select(
                card_burials.c.reason,
                card_burials.c.source_log_id,
            ).where(card_burials.c.card_id == card_id)
        ).one()


def _grade(
    context: AppContext,
    user: UserId,
    card_id: UUID,
    *,
    at: datetime | None = None,
):
    return context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=None,
            card_id=card_id,
            rating=3,
            at=at,
        ),
    )


def test_first_grade_buries_new_sibling_with_auto_provenance(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_new_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card

    result = _grade(context, user, first.id)

    assert _buried(content, user, second.id)
    reason, source = _burial(context, second.id)
    assert reason == "auto"
    assert source == result.result.log.id


def test_switch_off_does_not_bury_new_sibling(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card

    _grade(context, user, first.id)

    assert not _buried(content, user, second.id)


def test_review_siblings_buried_once_per_study_day(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_review_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card
    now = context.clock.now_utc()
    _scheduled(
        context,
        user,
        {
            first.id: (State.REVIEW, now),
            second.id: (State.REVIEW, now),
        },
    )

    _grade(context, user, first.id)
    assert _buried(content, user, second.id)

    content.unbury_card(user, second.id)
    assert not _buried(content, user, second.id)

    _grade(context, user, first.id)
    assert not _buried(content, user, second.id)


def test_interday_learning_sibling_is_buried(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_interday_learning_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card
    yesterday = context.clock.now_utc() - timedelta(days=1)
    _scheduled(
        context,
        user,
        {
            first.id: (State.LEARNING, yesterday),
            second.id: (State.LEARNING, yesterday),
        },
    )

    _grade(context, user, first.id)

    assert _buried(content, user, second.id)


def test_same_day_learning_sibling_is_not_buried(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_interday_learning_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card
    now = context.clock.now_utc()
    _scheduled(
        context,
        user,
        {
            first.id: (State.LEARNING, now),
            second.id: (State.LEARNING, now),
        },
    )

    _grade(context, user, first.id)

    assert not _buried(content, user, second.id)


def test_cram_first_grade_buries_new_sibling(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_new_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card

    submission = context.review_service.submit_cram(
        user,
        card_id=first.id,
        rating=3,
    )

    assert submission.scheduled
    assert _buried(content, user, second.id)


def test_second_cram_grade_is_practice_and_buries_nothing(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_new_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card

    first_submission = context.review_service.submit_cram(
        user,
        card_id=first.id,
        rating=3,
    )
    assert first_submission.scheduled
    assert _buried(content, user, second.id)
    content.unbury_card(user, second.id)

    second_submission = context.review_service.submit_cram(
        user,
        card_id=first.id,
        rating=3,
    )
    assert not second_submission.scheduled
    assert not _buried(content, user, second.id)


def test_auto_burial_is_not_created_without_a_review_log(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    _enable(content, user, bury_new_siblings=True)
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card

    result = _grade(context, user, first.id)

    with context.session_factory() as session:
        rows = session.execute(
            select(card_burials.c.card_id, card_burials.c.source_log_id).where(
                card_burials.c.card_id.in_([first.id, second.id])
            )
        ).all()
    assert rows == [(second.id, result.result.log.id)]
