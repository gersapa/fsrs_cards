"""Live optimizer queue refresh in an active session (ADR 0195)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import InvalidScope
from fsrs_cards_api.modules.sessions.models import (
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.ports import OptimizerReplanOptions
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)
OPTIONS = OptimizerReplanOptions(evaluation_rollouts=1, search_rollouts=1)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Live replan deck",
        preset_id=preset_id,
    )


def _review_card(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
    *,
    due: datetime,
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
                due=due,
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _plan(
    context: AppContext,
    user: object,
    deck_id: UUID,
    *,
    daily_attempt_cap: int,
):
    return context.exam_plan_service.create(
        user,  # type: ignore[arg-type]
        CreateExamPlanCommand(
            exam_at=NOW + timedelta(hours=24),
            daily_attempt_cap=daily_attempt_cap,
            optimizer="greedy",
            scope=ExamPlanScopeCommand(deck_ids=(deck_id,)),
        ),
    )


def _planned_card_ids(state) -> list[UUID]:
    return [
        item.card.id
        for item in state.items
        if item.item.status == "planned"
    ]


def _start(sessions: SessionService, user: object, seed: int = 5):
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=seed),
    )


def _submit(
    reviews: ReviewSubmissionService,
    user: object,
    session_id: UUID,
    card_id: UUID,
) -> None:
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=session_id, card_id=card_id, rating=3),
    )


def _today_cap(context: AppContext, user: object) -> int:
    record = context.exam_plan_service.latest(user)  # type: ignore[arg-type]
    assert record is not None
    day = record.result["days"][0]
    return int(day["attempt_cap"])


def test_live_replan_replaces_the_queue_and_keeps_the_budget_anchor(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    for index in range(5):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Live {index}",
            due=NOW - timedelta(minutes=1),
        )
    record = _plan(context, user, deck.id, daily_attempt_cap=10)
    state = _start(sessions, user)
    assert state.session.mode == "optimizer"
    anchor = dict(state.session.settings_json["optimizer"])

    first = _planned_card_ids(state)[0]
    _submit(reviews, user, state.session.id, first)
    refreshed = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert refreshed.session.id == state.session.id

    outcome = sessions.replan_optimizer_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        options=OPTIONS,
    )

    assert outcome.outcome == "replanned"
    assert outcome.reason is None
    adopted = outcome.state
    assert adopted.session.id == state.session.id
    metadata = adopted.session.settings_json["optimizer"]
    assert metadata["plan_id"] == anchor["plan_id"] == str(record.plan_id)
    assert metadata["plan_created_at"] == anchor["plan_created_at"]
    assert metadata["attempt_cap"] == anchor["attempt_cap"] == 10
    assert metadata["attempts_used"] == 1
    assert metadata["queue_revision"] == 1
    assert metadata["queue_plan_id"] != anchor["plan_id"]
    budget = adopted.session.settings_json["optimizer"]
    assert budget["queue_plan_attempts_base"] == 1
    planned = _planned_card_ids(adopted)
    assert planned
    reviewed = {
        item.card.id for item in adopted.items if item.item.status == "reviewed"
    }
    assert not reviewed & set(planned)
    assert len({item.card.id for item in adopted.items}) == len(adopted.items)


def test_two_replans_use_the_anchor_cap_and_never_increase_it(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    for index in range(5):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Chain {index}",
            due=NOW - timedelta(minutes=1),
        )
    _plan(context, user, deck.id, daily_attempt_cap=10)
    state = _start(sessions, user, seed=7)

    _submit(reviews, user, state.session.id, _planned_card_ids(state)[0])
    first = sessions.replan_optimizer_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        options=OPTIONS,
    )
    assert first.outcome == "replanned"
    assert _today_cap(context, user) == 9

    again = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    _submit(reviews, user, state.session.id, _planned_card_ids(again)[0])
    second = sessions.replan_optimizer_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        options=OPTIONS,
    )

    assert second.outcome == "replanned"
    # The new plan is built from the anchor, so its day cap excludes every
    # attempt since the session started (the chained-cap guard).
    assert _today_cap(context, user) == 8
    assert second.state.session.settings_json["optimizer"]["queue_revision"] == 2


def test_live_replan_rejects_a_non_optimizer_session(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    _review_card(
        context,
        content,
        user,
        deck.id,
        "Normal",
        due=NOW - timedelta(minutes=1),
    )
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, seed=3),
    )
    with pytest.raises(InvalidScope):
        sessions.replan_optimizer_session(
            user,  # type: ignore[arg-type]
            state.session.id,
            options=OPTIONS,
        )


def test_live_replan_respects_the_expected_revision(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    for index in range(4):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Revision {index}",
            due=NOW - timedelta(minutes=1),
        )
    _plan(context, user, deck.id, daily_attempt_cap=10)
    state = _start(sessions, user, seed=11)
    _submit(reviews, user, state.session.id, _planned_card_ids(state)[0])
    first = sessions.replan_optimizer_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        options=OPTIONS,
    )
    assert first.outcome == "replanned"

    stale = sessions.replan_optimizer_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        options=OPTIONS,
        expected_queue_revision=0,
    )

    assert stale.outcome == "unchanged"
    assert stale.reason == "session_changed"
    assert stale.state.session.settings_json["optimizer"]["queue_revision"] == 1


def test_live_replan_endpoint_shape(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
    client,
) -> None:
    deck = _deck(content, user)
    for index in range(4):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Api live {index}",
            due=NOW - timedelta(minutes=1),
        )
    _plan(context, user, deck.id, daily_attempt_cap=10)
    state = _start(sessions, user, seed=13)
    _submit(reviews, user, state.session.id, _planned_card_ids(state)[0])

    response = client.post(
        f"/v1/sessions/{state.session.id}/optimizer-replan",
        json={"evaluation_rollouts": 1, "search_rollouts": 1},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["outcome"] == "replanned"
    assert body["reason"] is None
    budget = body["session"]["session"]["optimizer_budget"]
    assert budget["queue_revision"] == 1
    assert budget["attempts_since_replan"] == 0
