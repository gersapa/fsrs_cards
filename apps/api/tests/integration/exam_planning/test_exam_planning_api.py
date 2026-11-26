"""Advisory exam-plan API: create, latest, get, replan, and no review writes."""

from __future__ import annotations

from datetime import timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_planning import exam_plans
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs


def _reviewed_card(client: TestClient) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Exam plan me", "back": "Answer"},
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


def _rows(context: AppContext) -> tuple[list[tuple[object, ...]], int]:
    with context.session_factory() as session:
        card_rows = [
            tuple(row)
            for row in session.execute(
                select(cards).order_by(cards.c.card_id)
            ).all()
        ]
        logs = len(session.execute(select(review_logs.c.log_id)).all())
    return card_rows, logs


def test_create_latest_get_and_replan(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)
    before = _rows(context)

    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "daily_attempt_cap": 100,
            "optimizer": "greedy",
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    assert plan["status"] == "feasible"
    assert plan["days"]
    assert any(
        action["card_id"] == str(card_id)
        for day in plan["days"]
        for action in day["actions"]
    )
    assert plan["predictions"]["eligible_cards"] >= 1

    latest = client.get("/v1/exam-plans/latest")
    assert latest.status_code == 200
    latest_body = latest.json()
    assert latest_body["plan_id"] == plan["plan_id"]
    assert latest_body["advisory_reason"] in {
        None,
        "stale",
        "no_plan_today",
        "budget_exhausted",
        "today_complete",
        "snapshot_unavailable",
    }
    if latest_body["next_action"] is not None:
        assert set(latest_body["next_action"]) == {
            "card_id",
            "plan_order",
            "estimated_marginal_gain",
            "due_at",
        }
    if latest_body["budget"] is not None:
        assert set(latest_body["budget"]) == {
            "study_date",
            "attempts_used",
            "attempts_allowed",
            "remaining",
            "completed_reviews",
        }

    fetched = client.get(f"/v1/exam-plans/{plan['plan_id']}")
    assert fetched.status_code == 200
    assert fetched.json()["plan_id"] == plan["plan_id"]

    replanned = client.post(f"/v1/exam-plans/{plan['plan_id']}/replan")
    assert replanned.status_code == 201, replanned.text
    newer = replanned.json()
    assert newer["plan_id"] != plan["plan_id"]
    assert newer["supersedes_plan_id"] == plan["plan_id"]

    old = client.get(f"/v1/exam-plans/{plan['plan_id']}").json()
    assert old["superseded_at"] is not None
    assert client.get("/v1/exam-plans/latest").json()["plan_id"] == newer["plan_id"]

    assert _rows(context) == before


def test_plan_uses_the_generic_grade_model_by_default(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)

    created = client.post(
        "/v1/exam-plans",
        json={"exam_at": exam_at.isoformat(), "daily_attempt_cap": 100},
    )
    assert created.status_code == 201, created.text
    plan = created.json()

    assert plan["request"]["personalized_model"] is False
    grade_model = plan["grade_model"]
    assert grade_model["mode"] == "fallback"
    assert grade_model["personalized"] is False
    assert any(
        warning.startswith("personalized_model_not_opted_in")
        for warning in grade_model["warnings"]
    )
    assert client.get(f"/v1/exam-plans/{plan['plan_id']}").json()["grade_model"] == (
        grade_model
    )


def test_plan_persists_grade_model_provenance(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)

    created = client.post(
        "/v1/exam-plans",
        json={"exam_at": exam_at.isoformat(), "daily_attempt_cap": 100},
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    grade_model = plan["grade_model"]

    assert grade_model["source"] == "fallback"
    assert grade_model["label"] == "fallback"
    assert grade_model["artifact_hash"] is None

    with context.session_factory() as session:
        row = (
            session.execute(
                select(exam_plans).where(
                    exam_plans.c.plan_id == UUID(plan["plan_id"])
                )
            )
            .mappings()
            .one()
        )
    assert row["grade_model_id"] == grade_model["model_id"]
    assert row["grade_model_version"] == grade_model["model_version"]
    assert row["grade_model_source"] == "fallback"
    assert row["grade_model_artifact_hash"] is None
    assert row["grade_model_label"] == "fallback"
    assert row["grade_model_personalized"] is False


def test_personalized_opt_in_survives_replan(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)

    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "daily_attempt_cap": 100,
            "personalized_model": True,
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()

    assert plan["request"]["personalized_model"] is True
    grade_model = plan["grade_model"]
    assert grade_model["mode"] == "fallback"
    assert grade_model["personalized"] is False
    assert any(
        warning.startswith("personalized_model_unavailable")
        for warning in grade_model["warnings"]
    )
    assert not any(
        warning.startswith("personalized_model_greedy_no_effect")
        for warning in plan["warnings"]
    )

    replanned = client.post(f"/v1/exam-plans/{plan['plan_id']}/replan")
    assert replanned.status_code == 201, replanned.text
    assert replanned.json()["request"]["personalized_model"] is True


def test_rolling_replan_uses_real_reviews(
    context: AppContext,
    client: TestClient,
) -> None:
    card_id = _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)
    created = client.post(
        "/v1/exam-plans",
        json={"exam_at": exam_at.isoformat(), "optimizer": "greedy"},
    )
    assert created.status_code == 201, created.text
    plan = created.json()

    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(card_id), "rating": 3},
    )
    assert reviewed.status_code == 200, reviewed.text
    before = _rows(context)

    stale = client.get("/v1/exam-plans/latest").json()
    assert stale["stale"] is True
    assert stale["stale_reason"] == "snapshot_changed"

    rolled = client.post(
        f"/v1/exam-plans/{plan['plan_id']}/rolling-replan",
        json={"evaluation_rollouts": 5, "search_rollouts": 1},
    )
    assert rolled.status_code == 201, rolled.text
    newer = rolled.json()
    assert newer["optimizer"] == "rolling"
    assert newer["supersedes_plan_id"] == plan["plan_id"]
    assert newer["predictions"]["completed_reviews"] >= 1
    assert newer["predictions"]["policy"] == "FULLY_OPTIMIZED"
    assert newer["stale"] is False
    assert _rows(context) == before

    latest = client.get("/v1/exam-plans/latest").json()
    assert latest["plan_id"] == newer["plan_id"]
    assert latest["stale"] is False

    old = client.get(f"/v1/exam-plans/{plan['plan_id']}").json()
    assert old["superseded_at"] is not None


def test_unknown_plan_is_not_found(client: TestClient) -> None:
    response = client.get(f"/v1/exam-plans/{uuid4()}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_exam_in_the_past_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/exam-plans",
        json={"exam_at": "2020-01-01T00:00:00Z"},
    )
    assert response.status_code == 422
