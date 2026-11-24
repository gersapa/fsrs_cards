"""Strategy -> active plan: evaluate a chosen policy and supersede the plan."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_planning.models import exam_plans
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


def _count(context: AppContext, table: Any) -> int:
    with context.session_factory() as session:
        return int(
            session.execute(select(func.count()).select_from(table)).scalar_one()
        )


def _body(context: AppContext, **overrides: Any) -> dict[str, Any]:
    now = context.clock.now_utc()
    body: dict[str, Any] = {
        "exam_at": (now + timedelta(days=10)).isoformat(),
        "daily_attempt_cap": 100,
        "optimizer": "greedy",
        "policy": "FULLY_OPTIMIZED",
        "evaluation_rollouts": 2,
        "search_rollouts": 1,
        "evaluation_seed": 0,
    }
    body.update(overrides)
    return body


def test_from_policy_supersedes_and_keeps_the_policy(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client, "Policy plan me")
    now = context.clock.now_utc()

    first = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": (now + timedelta(days=10)).isoformat(),
            "daily_attempt_cap": 100,
        },
    )
    assert first.status_code == 201, first.text
    first_plan = first.json()

    comparison = client.post(
        "/v1/exam-plans/compare",
        json={
            "exam_at": (now + timedelta(days=10)).isoformat(),
            "daily_attempt_cap": 100,
            "optimizer": "greedy",
            "evaluation_rollouts": 2,
            "search_rollouts": 1,
            "evaluation_seed": 0,
        },
    )
    assert comparison.status_code == 200, comparison.text
    source_fingerprint = comparison.json()["source_fingerprint"]

    before_plans = _count(context, exam_plans)
    before_logs = _count(context, review_logs)
    before_cards = _count(context, cards)

    response = client.post("/v1/exam-plans/from-policy", json=_body(context))
    assert response.status_code == 201, response.text
    plan = response.json()

    assert plan["optimizer"] == "FULLY_OPTIMIZED"
    assert plan["request"]["policy"] == "FULLY_OPTIMIZED"
    assert plan["predictions"]["policy"] == "FULLY_OPTIMIZED"
    assert plan["predictions"]["daily_schedule_source"] == "first_rollout"
    assert plan["snapshot_fingerprint"] == source_fingerprint
    assert _count(context, exam_plans) == before_plans + 1
    assert _count(context, review_logs) == before_logs
    assert _count(context, cards) == before_cards

    latest = client.get("/v1/exam-plans/latest").json()
    assert latest["plan_id"] == plan["plan_id"]
    old = client.get(f"/v1/exam-plans/{first_plan['plan_id']}").json()
    assert old["superseded_at"] is not None

    replanned = client.post(f"/v1/exam-plans/{plan['plan_id']}/replan")
    assert replanned.status_code == 201, replanned.text
    replanned_plan = replanned.json()
    assert replanned_plan["request"]["policy"] == "FULLY_OPTIMIZED"
    assert replanned_plan["optimizer"] == "FULLY_OPTIMIZED"

    rolled = client.post(
        f"/v1/exam-plans/{replanned_plan['plan_id']}/rolling-replan",
        json={"evaluation_rollouts": 2, "search_rollouts": 1},
    )
    assert rolled.status_code == 201, rolled.text
    assert rolled.json()["request"]["policy"] == "FULLY_OPTIMIZED"
    assert rolled.json()["optimizer"] == "FULLY_OPTIMIZED"


def test_regular_fsrs_can_become_the_plan(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client, "Regular policy plan")
    response = client.post(
        "/v1/exam-plans/from-policy",
        json=_body(context, policy="REGULAR_FSRS"),
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["optimizer"] == "REGULAR_FSRS"
    assert body["predictions"]["policy"] == "REGULAR_FSRS"


def test_from_policy_keeps_the_personalized_opt_in(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client, "Personalized policy plan")
    response = client.post(
        "/v1/exam-plans/from-policy",
        json=_body(context, personalized_model=True),
    )
    assert response.status_code == 201, response.text
    plan = response.json()

    assert plan["request"]["personalized_model"] is True
    grade_model = plan["grade_model"]
    assert grade_model["personalized"] is False
    assert any(
        warning.startswith("personalized_model_unavailable")
        for warning in grade_model["warnings"]
    )


def test_no_reviews_and_unknown_policies_are_rejected(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client, "Rejected policy plan")
    for policy in ("NO_REVIEWS", "NOT_A_POLICY"):
        response = client.post(
            "/v1/exam-plans/from-policy",
            json=_body(context, policy=policy),
        )
        assert response.status_code == 422, (policy, response.text)
        assert response.json()["error"]["code"] == "validation_error"
