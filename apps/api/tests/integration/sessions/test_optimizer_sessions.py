"""Explicit optimizer sessions: plan queue, fallback, and all-attempt budget."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.errors import DailyLimitExceeded
from fsrs_core.kernel.ids import CardId
from sqlalchemy import update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.sessions.models import review_sessions
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.exam_planning.errors import ExamPlanNotFound
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import (
    OptimizerBudgetExhausted,
    OptimizerSessionExpired,
)
from fsrs_cards_api.modules.sessions.models import (
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.schemas import optimizer_budget_out
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Optimizer deck",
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


def _today_action_ids(record) -> list[UUID]:
    assert record.result["days"], "the optimizer produced no study days"
    return [
        UUID(str(action["card_id"]))
        for action in record.result["days"][0]["actions"]
    ]


def _item_card_ids(state: SessionState) -> list[UUID]:
    return [item.card.id for item in state.items]


def test_optimizer_session_api_accepts_the_plan(
    context: AppContext,
    content: ContentService,
    user: object,
    client,
) -> None:
    deck = _deck(content, user)
    for index in range(2):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"API {index}",
            due=NOW - timedelta(minutes=1),
        )
    record = _plan(context, user, deck.id, daily_attempt_cap=100)
    response = client.post(
        "/v1/sessions",
        json={
            "optimizer": True,
            "optimizer_plan_id": str(record.plan_id),
            "filtered": False,
            "allow_ahead": False,
            "start_ahead": False,
            "ahead_horizon_days": 1,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["session"]["mode"] == "optimizer"
    assert body["items"]
    assert {item["source_kind"] for item in body["items"]} == {"optimizer"}
    budget = body["session"]["optimizer_budget"]
    assert budget["plan_id"] == str(record.plan_id)
    assert budget["attempt_cap"] == 100
    assert budget["attempts_used"] == 0
    assert budget["remaining"] == 100
    assert budget["study_day"]


def test_optimizer_session_follows_today_plan_order(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    for index in range(3):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Card {index}",
            due=NOW - timedelta(minutes=1),
        )
    record = _plan(context, user, deck.id, daily_attempt_cap=100)
    expected = _today_action_ids(record)

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            settings=DETERMINISTIC,
            optimizer=True,
            seed=7,
        ),
    )

    reason = state.session.coverage_json.get("optimizer_fallback")
    assert reason is None, reason
    assert state.session.mode == "optimizer"
    assert {item.item.source_kind for item in state.items} == {"optimizer"}
    assert _item_card_ids(state) == expected
    metadata = state.session.settings_json["optimizer"]
    assert metadata["plan_id"] == str(record.plan_id)
    assert metadata["attempt_cap"] == 100
    assert metadata["study_day"]
    assert metadata["plan_created_at"]
    assert state.session.coverage_json["optimizer_plan_id"] == str(record.plan_id)


def test_optimizer_session_falls_back_without_a_plan(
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
        "Due",
        due=NOW - timedelta(minutes=1),
    )

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=3),
    )

    assert state.session.mode == "normal"
    assert state.session.coverage_json["optimizer_fallback"] == "no_plan"
    assert optimizer_budget_out(state.session) is None


def test_optimizer_session_budget_tracks_reviews(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    client,
) -> None:
    deck = _deck(content, user)
    for index in range(2):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Tracked {index}",
            due=NOW - timedelta(minutes=1),
        )
    record = _plan(context, user, deck.id, daily_attempt_cap=10)
    started = client.post(
        "/v1/sessions",
        json={
            "optimizer": True,
            "filtered": False,
            "allow_ahead": False,
            "start_ahead": False,
            "ahead_horizon_days": 1,
        },
    )
    assert started.status_code == 201, started.text
    body = started.json()
    session_id = UUID(body["session"]["session_id"])
    budget = body["session"]["optimizer_budget"]
    assert budget["plan_id"] == str(record.plan_id)
    assert budget["attempts_used"] == 0
    assert budget["remaining"] == 10

    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=session_id,
            card_id=UUID(body["items"][0]["card_id"]),
            rating=3,
        ),
    )

    refreshed = client.get(f"/v1/sessions/{session_id}")
    assert refreshed.status_code == 200, refreshed.text
    updated = refreshed.json()["session"]
    assert updated["optimizer_budget"]["attempts_used"] == 1
    assert updated["optimizer_budget"]["remaining"] == 9
    assert updated["settings"]["optimizer"]["attempts_used"] == 1


def test_optimizer_session_unknown_plan_is_not_found(
    user: object,
    sessions: SessionService,
) -> None:
    with pytest.raises(ExamPlanNotFound):
        sessions.start_session(
            user,  # type: ignore[arg-type]
            StartSessionCommand(
                settings=DETERMINISTIC,
                optimizer_plan_id=uuid4(),
                seed=3,
            ),
        )


def test_optimizer_cap_rejects_the_next_attempt(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    for index in range(3):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Budget {index}",
            due=NOW - timedelta(minutes=1),
        )
    _plan(context, user, deck.id, daily_attempt_cap=2)
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=11),
    )
    assert state.session.mode == "optimizer"
    assert len(state.items) >= 2

    settings = dict(state.session.settings_json)
    metadata = dict(settings["optimizer"])
    metadata["attempt_cap"] = 1
    settings["optimizer"] = metadata
    with context.session_factory() as session:
        session.execute(
            update(review_sessions)
            .where(review_sessions.c.session_id == state.session.id)
            .values(settings_json=settings)
        )
        session.commit()

    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=state.items[0].card.id,
            rating=3,
        ),
    )
    with pytest.raises(OptimizerBudgetExhausted):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=state.items[1].card.id,
                rating=3,
            ),
        )


def test_optimizer_restart_falls_back_when_the_plan_became_stale(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    for index in range(2):
        _review_card(
            context,
            content,
            user,
            deck.id,
            f"Stale {index}",
            due=NOW - timedelta(minutes=1),
        )
    _plan(context, user, deck.id, daily_attempt_cap=100)
    first = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=23),
    )
    assert first.session.mode == "optimizer"
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=first.session.id,
            card_id=first.items[0].card.id,
            rating=3,
        ),
    )

    second = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=24),
    )
    assert second.session.mode == "normal"
    assert second.session.coverage_json["optimizer_fallback"] == "stale"


def test_optimizer_attempts_do_not_bypass_preset_limits(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    _review_card(
        context,
        content,
        user,
        deck.id,
        "Limit",
        due=NOW - timedelta(minutes=1),
    )
    _plan(context, user, deck.id, daily_attempt_cap=100)
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=17),
    )
    assert state.session.mode == "optimizer"

    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=0,
        reviews_per_day=0,
    )

    with pytest.raises(DailyLimitExceeded):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=state.items[0].card.id,
                rating=3,
            ),
        )


def test_optimizer_session_rejects_a_later_study_day(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    _review_card(
        context,
        content,
        user,
        deck.id,
        "Expiry",
        due=NOW - timedelta(minutes=1),
    )
    _plan(context, user, deck.id, daily_attempt_cap=100)
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(settings=DETERMINISTIC, optimizer=True, seed=19),
    )

    with pytest.raises(OptimizerSessionExpired):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=state.items[0].card.id,
                rating=3,
                at=NOW + timedelta(days=2),
            ),
        )
