"""The comparison route returns four policies and never writes state."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_planning.models import exam_plans
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.modules.exam_compare.api import router as exam_compare_router

COMPARISON_NAMES = {
    "regular_vs_none",
    "supplemental_vs_regular",
    "optimized_vs_regular",
    "optimized_vs_none",
    "optimized_vs_supplemental",
}


@pytest.fixture
def compare_client(context: AppContext) -> Iterator[TestClient]:
    """The app with the comparison router mounted.

    ``app_factory.py`` is an integrator-owned file; mounting the router here
    keeps this suite green before and after integration.
    """
    application = create_app(context)
    application.include_router(exam_compare_router)
    with TestClient(application, raise_server_exceptions=False) as test_client:
        yield test_client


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


def _request_body(context: AppContext, **overrides: Any) -> dict[str, Any]:
    now = context.clock.now_utc()
    body: dict[str, Any] = {
        "scenario_id": str(uuid4()),
        "exam_at": (now + timedelta(days=10)).isoformat(),
        "plan_start_at": now.isoformat(),
        "daily_attempt_cap": 100,
        "optimizer": "greedy",
    }
    body.update(overrides)
    return body


def test_compare_returns_four_policies_and_writes_nothing(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    _reviewed_card(compare_client, "Compare me")
    before_plans = _count(context, exam_plans)
    before_logs = _count(context, review_logs)
    before_cards = _count(context, cards)

    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["policies"] == [
        "NO_REVIEWS",
        "REGULAR_FSRS",
        "FSRS_PLUS_OPTIMIZED",
        "FULLY_OPTIMIZED",
    ]
    assert body["primary_comparison"] == "optimized_vs_regular"
    assert body["run_id"]
    assert body["scenario_id"]
    assert body["snapshot_fingerprint"]
    assert body["source_fingerprint"]
    assert isinstance(body["warnings"], list)

    payload = body["payload"]
    assert payload["run_id"] == body["run_id"]
    assert payload["primary_comparison"] == body["primary_comparison"]
    assert set(payload["comparisons"]) == COMPARISON_NAMES
    assert [item["policy"] for item in payload["policy_results"]] == body["policies"]
    first = payload["policy_results"][0]
    assert "weighted_recall" in first
    assert "attempts_used" in first
    assert "time_used_seconds" in first
    assert "uncertainty" in first
    assert payload["comparisons"]["optimized_vs_regular"]["difference"] is not None

    assert _count(context, exam_plans) == before_plans == 0
    assert _count(context, review_logs) == before_logs
    assert _count(context, cards) == before_cards


def test_compare_honours_selected_policies_and_options(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    _reviewed_card(compare_client, "Subset me")

    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(
            context,
            policies=["REGULAR_FSRS", "FULLY_OPTIMIZED"],
            evaluation_rollouts=2,
            search_rollouts=1,
            search_seed=7,
            evaluation_seed=3,
        ),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["policies"] == ["REGULAR_FSRS", "FULLY_OPTIMIZED"]
    assert body["payload"]["evaluation_rollouts"] == 2
    assert body["payload"]["search_rollouts"] == 1
    assert body["payload"]["search_seed"] == 7
    assert body["payload"]["evaluation_seed"] == 3


def test_compare_defaults_to_the_generic_grade_model(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    _reviewed_card(compare_client, "Generic model")

    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context),
    )

    assert response.status_code == 200, response.text
    grade_model = response.json()["grade_model"]
    assert grade_model["mode"] == "fallback"
    assert grade_model["personalized"] is False
    assert grade_model["model_id"] == "fsrs_profile_defaults"
    assert any(
        warning.startswith("personalized_model_not_opted_in")
        for warning in grade_model["warnings"]
    )


def test_compare_personalized_opt_in_falls_back_when_the_sample_is_too_small(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    _reviewed_card(compare_client, "Too little history")

    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context, personalized_model=True),
    )

    assert response.status_code == 200, response.text
    grade_model = response.json()["grade_model"]
    assert grade_model["mode"] == "fallback"
    assert grade_model["personalized"] is False
    assert any(
        warning.startswith("personalized_model_unavailable")
        for warning in grade_model["warnings"]
    )


def test_compare_works_on_an_empty_library(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["policies"] == [
        "NO_REVIEWS",
        "REGULAR_FSRS",
        "FSRS_PLUS_OPTIMIZED",
        "FULLY_OPTIMIZED",
    ]
    assert len(body["payload"]["policy_results"]) == 4
    assert body["payload"]["comparisons"]["optimized_vs_regular"] is not None


def test_compare_rejects_an_unknown_policy(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    _reviewed_card(compare_client, "Unknown policy")

    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context, policies=["NOT_A_POLICY"]),
    )

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "comparison_invalid"


def test_compare_rejects_out_of_range_rollouts(
    context: AppContext,
    compare_client: TestClient,
) -> None:
    response = compare_client.post(
        "/v1/exam-plans/compare",
        json=_request_body(context, evaluation_rollouts=0, search_rollouts=999),
    )

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "validation_error"
