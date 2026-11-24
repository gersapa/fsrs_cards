"""Optimizer day rollover: the session ends as ``optimizer_rollover`` and a
fresh plan can start the next session without a schema change."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId
from sqlalchemy import update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.sessions.models import review_sessions
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import OptimizerSessionExpired
from fsrs_cards_api.modules.sessions.models import (
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Rollover deck",
        preset_id=preset_id,
    )


def _review_card(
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
                due=NOW - timedelta(minutes=1),
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _plan(context: AppContext, user: object, deck_id: UUID):
    return context.exam_plan_service.create(
        user,  # type: ignore[arg-type]
        CreateExamPlanCommand(
            exam_at=NOW + timedelta(hours=24),
            daily_attempt_cap=100,
            optimizer="greedy",
            scope=ExamPlanScopeCommand(deck_ids=(deck_id,)),
        ),
    )


def _start(sessions: SessionService, user: object, seed: int) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            settings=DETERMINISTIC,
            optimizer=True,
            seed=seed,
        ),
    )


def test_rollover_end_reason_then_a_fresh_optimizer_session_starts(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
    client,
) -> None:
    deck = _deck(content, user)
    for index in range(2):
        _review_card(context, content, user, deck.id, f"Rollover {index}")
    record = _plan(context, user, deck.id)
    first = _start(sessions, user, seed=31)
    assert first.session.mode == "optimizer"

    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=first.session.id,
            card_id=first.items[0].card.id,
            rating=3,
        ),
    )

    ended = sessions.end_session(
        user,  # type: ignore[arg-type]
        first.session.id,
        reason="optimizer_rollover",
    )
    assert ended.session.status == "ended"
    assert ended.session.ended_reason == "optimizer_rollover"

    # The next day's workflow: one rolling replan, then a fresh session.
    refreshed = context.exam_plan_service.rolling_replan(
        user,  # type: ignore[arg-type]
        record.plan_id,
    )
    second = _start(sessions, user, seed=32)
    assert second.session.mode == "optimizer"
    assert second.session.id != first.session.id
    metadata = second.session.settings_json["optimizer"]
    assert metadata["plan_id"] == str(refreshed.plan_id)
    assert metadata["study_day"] == ended.session.settings_json["optimizer"]["study_day"]

    response = client.get(f"/v1/sessions/{second.session.id}")
    assert response.status_code == 200, response.text
    budget = response.json()["session"]["optimizer_budget"]
    assert budget["plan_id"] == str(refreshed.plan_id)
    assert budget["remaining"] == max(0, budget["attempt_cap"] - budget["attempts_used"])


def test_expired_session_can_be_closed_with_the_rollover_reason(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    _review_card(context, content, user, deck.id, "Expired")
    _plan(context, user, deck.id)
    state = _start(sessions, user, seed=41)
    assert state.session.mode == "optimizer"

    # Move the stored plan day to a clearly different day, as if midnight passed.
    # A fixed past date keeps the test independent of the run's clock and the
    # user's day-start hour.
    settings = dict(state.session.settings_json)
    metadata = dict(settings["optimizer"])
    metadata["study_day"] = "2000-01-01"
    settings["optimizer"] = metadata
    with context.session_factory() as session:
        session.execute(
            update(review_sessions)
            .where(review_sessions.c.session_id == state.session.id)
            .values(settings_json=settings)
        )
        session.commit()

    with pytest.raises(OptimizerSessionExpired):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=state.items[0].card.id,
                rating=3,
            ),
        )

    ended = sessions.end_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        reason="optimizer_rollover",
    )
    assert ended.session.ended_reason == "optimizer_rollover"
