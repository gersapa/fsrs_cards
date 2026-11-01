"""Exam planning service, persistence, staleness, and feasibility."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from uuid import uuid4

import pytest
from exam_revision.domain.errors import PlanVersionConflict
from exam_revision.domain.models import CapacityObservation
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.planning.repositories import SqlPlanRepository
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.planning.models import CreatePlanCommand, PlanScopeCommand
from fsrs_cards_api.modules.planning.service import PlanningService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: object, name: str = "Exam"):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=preset_id,
    )


def _notes(content: ContentService, user: object, deck_id, count: int = 3) -> None:
    for index in range(count):
        content.create_note(
            user,  # type: ignore[arg-type]
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=deck_id,
                fields={"front": f"Q{index}", "back": f"A{index}"},
            ),
        )


def _command(
    content: ContentService,
    user: object,
    deck_id,
    *,
    available_days: int = 7,
    target_retention: float | None = 0.9,
    time_per_day_minutes: int | None = 60,
    blackout_days: tuple[StudyDay, ...] = (),
    include_new: bool = True,
) -> CreatePlanCommand:
    settings = content.get_settings(user)  # type: ignore[arg-type]
    start_day = settings.calendar.study_day(NOW)
    target_at = datetime.combine(
        NOW.date() + timedelta(days=available_days + 3),
        time(9, 0),
        tzinfo=UTC,
    )
    return CreatePlanCommand(
        target_at=target_at,
        target_timezone="UTC",
        start_day=start_day,
        available_days=available_days,
        target_retention=target_retention,
        time_per_day_minutes=time_per_day_minutes,
        scope=PlanScopeCommand(
            deck_ids=(deck_id,),
            include_new_cards=include_new,
        ),
        blackout_days=blackout_days,
    )


def test_create_plan_persists_versions_and_request(
    context: AppContext,
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    result = planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]

    assert result.plan.version == 1
    assert result.plan.review_count > 0
    assert result.forecast.coverage == pytest.approx(1.0)
    assert result.plan.request.target_retention == 0.9

    bundle = planning.latest_bundle(user)  # type: ignore[arg-type]
    assert bundle is not None
    stored, summary, metadata = bundle
    assert stored.plan_id == result.plan.plan_id
    assert stored.version == 1
    assert summary is not None and "feasible" in summary
    assert metadata.stale_at is None
    assert stored.request == result.plan.request

    versions = planning.list_versions(user)  # type: ignore[arg-type]
    assert len(versions) == 1
    assert versions[0].version == 1


def test_replan_appends_a_version(
    context: AppContext,
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    first = planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]
    second = planning.replan(user, first.plan.plan_id)  # type: ignore[arg-type]
    assert second.plan.version == 2
    assert second.plan.plan_id == first.plan.plan_id
    assert second.diff is not None
    assert len(planning.list_versions(user)) == 2  # type: ignore[arg-type]

    repository = SqlPlanRepository(context.session_factory)
    with pytest.raises(PlanVersionConflict):
        repository.save_plan(second.plan)


def test_rest_days_are_blackout_days(
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id, 6)
    settings = content.get_settings(user)  # type: ignore[arg-type]
    start = settings.calendar.study_day(NOW)
    rest = start.add_days(2)
    result = planning.create_plan(
        user,  # type: ignore[arg-type]
        _command(content, user, deck.id, blackout_days=(rest,)),
    )
    rest_day = next(day for day in result.plan.days if day.study_day == rest)
    assert rest_day.reviews == ()
    assert rest_day.estimated_minutes == 0.0
    # The expected forecast stays the expected model, not the all-good bound.
    assert result.all_good_forecast is not None
    assert result.all_good_forecast.mean >= result.forecast.mean


def test_infeasible_target_is_reported_honestly(
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id, 12)
    result = planning.create_plan(
        user,  # type: ignore[arg-type]
        _command(
            content,
            user,
            deck.id,
            available_days=3,
            target_retention=0.99,
            time_per_day_minutes=1,
        ),
    )
    assert result.feasible is False
    assert result.gap_to_target is not None and result.gap_to_target > 0
    assert result.warnings
    assert result.options
    assert result.all_good_forecast is not None


def test_ahead_staleness_predicate(
    context: AppContext,
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    result = planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]
    planned = next(
        review for day in result.plan.days for review in day.reviews
    )
    settings = content.get_settings(user)  # type: ignore[arg-type]
    planned_start = settings.calendar.day_start(planned.study_day)
    matching_due = planned_start + timedelta(hours=3)

    planning.on_review(
        user,  # type: ignore[arg-type]
        planned.card_id,
        "ahead",
        matching_due,
        NOW,
    )
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None and meta.stale_at is None

    mismatch_due = settings.calendar.day_start(
        planned.study_day.add_days(1)
    ) + timedelta(hours=3)
    planning.on_review(
        user,  # type: ignore[arg-type]
        planned.card_id,
        "ahead",
        mismatch_due,
        NOW,
    )
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None
    assert meta.stale_reason == "ahead_due_mismatch"
    assert meta.stale_at is not None


def test_ahead_outside_plan_marks_stale(
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]
    outside = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "outside", "back": "x"},
        ),
    )
    planning.on_review(
        user,  # type: ignore[arg-type]
        outside.cards[0].card.id,
        "ahead",
        NOW,
        NOW,
    )
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None and meta.stale_reason == "ahead_outside_plan"


def test_filtered_review_marks_active_plan_stale(
    context: AppContext,
    content: ContentService,
    user: object,
    planning: PlanningService,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(randomization_mode="off"),
            seed=4,
            mode="filtered",
            include_new=True,
        ),
    )
    item = state.next_item
    assert item is not None
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None
    assert meta.stale_reason == "filtered_review"
    assert meta.stale_at is not None


def test_stale_resolution_continue_and_replan(
    content: ContentService,
    user: object,
    planning: PlanningService,
) -> None:
    deck = _deck(content, user)
    _notes(content, user, deck.id)
    result = planning.create_plan(user, _command(content, user, deck.id))  # type: ignore[arg-type]
    planning.on_review(
        user,  # type: ignore[arg-type]
        uuid4(),
        "filtered",
        NOW,
        NOW,
    )
    planning.resolve_stale(user, result.plan.plan_id, resolution="continue")  # type: ignore[arg-type]
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None and meta.stale_resolution == "continue"
    assert meta.stale_at is not None

    replanned = planning.resolve_stale(
        user,  # type: ignore[arg-type]
        result.plan.plan_id,
        resolution="replan",
    )
    assert replanned is not None
    assert replanned.plan.version == 2
    meta = planning.latest_meta(user)  # type: ignore[arg-type]
    assert meta is not None and meta.stale_at is None


def test_capacity_observations_round_trip(
    context: AppContext,
    content: ContentService,
    user: object,
) -> None:
    repository = SqlPlanRepository(context.session_factory)
    settings = content.get_settings(user)  # type: ignore[arg-type]
    day = settings.calendar.study_day(NOW)
    repository.save_capacity_observation(
        CapacityObservation(
            user_id=user,  # type: ignore[arg-type]
            study_day=day,
            reviews_completed=42,
            minutes_used=12.5,
            queue_had_work=True,
        )
    )
    observations = repository.list_capacity_observations(user, 10)  # type: ignore[arg-type]
    assert len(observations) == 1
    assert observations[0].reviews_completed == 42
    assert observations[0].minutes_used == pytest.approx(12.5)
