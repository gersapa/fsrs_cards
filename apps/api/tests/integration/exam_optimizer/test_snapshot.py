"""Gate 2: snapshot round-trip and a read-only greedy plan on a real library."""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_exam_optimizer import CardState, PolicyComparisonOptions
from sqlalchemy import select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer import (
    ExamPlanRequest,
    build_memory_snapshot,
    compare_for_user,
    optimize_for_user,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs


def _reviewed_card(client: TestClient, front: str) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    card_id = UUID(note.json()["cards"][0]["card_id"])
    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(card_id), "rating": 4},
    )
    assert reviewed.status_code == 200, reviewed.text
    return card_id


def _card_rows(context: AppContext) -> list[tuple[object, ...]]:
    with context.session_factory() as session:
        return [
            tuple(row)
            for row in session.execute(
                select(cards).order_by(cards.c.card_id)
            ).all()
        ]


def test_snapshot_maps_the_authoritative_card_and_projection(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _reviewed_card(client, "Snapshot me")
    user_id = context.local_profile_lock.user_id()

    snapshot = build_memory_snapshot(
        context.session_factory,
        user_id,
        now=context.clock.now_utc(),
    )

    assert snapshot.subject_id == str(user_id)
    card = next(item for item in snapshot.cards if item.card_id == str(card_id))
    assert card.state is CardState.REVIEW
    assert card.preset_id in snapshot.presets
    assert card.deck_id is not None
    assert card.retention_override is not None
    assert card.step is None


def test_greedy_plan_is_read_only_and_selects_a_due_review(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _reviewed_card(client, "Plan me")
    user_id = context.local_profile_lock.user_id()
    now = context.clock.now_utc()
    before_cards = _card_rows(context)
    with context.session_factory() as session:
        before_logs = len(session.execute(select(review_logs.c.log_id)).all())

    request = ExamPlanRequest(
        scenario_id=str(uuid4()),
        exam_at=now + timedelta(days=10),
        plan_start_at=now,
        daily_attempt_cap=100,
    )
    view = optimize_for_user(
        context.session_factory,
        user_id,
        request,
        now=now,
    )

    assert view.status == "feasible"
    assert view.days
    planned = {
        action.card_id
        for day in view.days
        for action in day.actions
    }
    assert str(card_id) in planned
    assert view.predictions["eligible_cards"] >= 1

    assert _card_rows(context) == before_cards
    with context.session_factory() as session:
        after_logs = len(session.execute(select(review_logs.c.log_id)).all())
    assert after_logs == before_logs


def test_shadow_policy_comparison_is_read_only(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client, "Compare me")
    user_id = context.local_profile_lock.user_id()
    now = context.clock.now_utc()
    before_cards = _card_rows(context)
    with context.session_factory() as session:
        before_logs = len(session.execute(select(review_logs.c.log_id)).all())

    request = ExamPlanRequest(
        scenario_id=str(uuid4()),
        exam_at=now + timedelta(days=10),
        plan_start_at=now,
        daily_attempt_cap=100,
    )
    view = compare_for_user(
        context.session_factory,
        user_id,
        request,
        now=now,
        options=PolicyComparisonOptions(
            evaluation_rollouts=10,
            search_rollouts=1,
            search_seed=0,
            evaluation_seed=0,
        ),
    )

    assert view.primary_comparison == "optimized_vs_regular"
    assert view.policies == (
        "NO_REVIEWS",
        "REGULAR_FSRS",
        "FSRS_PLUS_OPTIMIZED",
        "FULLY_OPTIMIZED",
    )
    payload = view.to_dict()
    assert set(payload["comparisons"]) == {  # type: ignore[arg-type]
        "regular_vs_none",
        "supplemental_vs_regular",
        "optimized_vs_regular",
        "optimized_vs_none",
        "optimized_vs_supplemental",
    }

    assert _card_rows(context) == before_cards
    with context.session_factory() as session:
        after_logs = len(session.execute(select(review_logs.c.log_id)).all())
    assert after_logs == before_logs
