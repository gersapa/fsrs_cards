"""Stored grade-model API: upload an export, list it, and plan from it."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import CardState, Rating, ReviewObservation
from sqlalchemy import insert

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token


def _observations(count: int) -> tuple[ReviewObservation, ...]:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    ratings = tuple(Rating)
    return tuple(
        ReviewObservation(
            card_id=f"card-{index % 5}",
            review_time=start + timedelta(hours=index),
            study_day=date(2026, 1, 1) + timedelta(days=index // 24),
            rating=ratings[index % len(ratings)],
            state_before=CardState.REVIEW,
            state_after=CardState.REVIEW,
            sequence=index,
            log_id=f"log-{index}",
        )
        for index in range(count)
    )


def _payload(user_id: str, *, count: int = 60) -> dict[str, object]:
    return {
        "schema": "exam_calibration_observations/1",
        "generated_at": datetime(2026, 1, 1, tzinfo=UTC).isoformat(),
        "source": "real",
        "personalized": False,
        "user_id": user_id,
        "window": {"since": None, "until": None},
        "include_post_reset": False,
        "count": count,
        "eligible_count": count,
        "total_count": count,
        "excluded_post_reset": 0,
        "minimum_data": {
            "minimum_observations": 50,
            "eligible_observations": count,
            "meets_minimum": count >= 50,
        },
        "observations": [
            observation.to_dict() for observation in _observations(count)
        ],
        "reset_boundaries": [],
        "real_fitting": {
            "gated": True,
            "statement": "personalized fitting is opt-in and sample-gated",
        },
        "warnings": [],
    }


def _reviewed_card(client: TestClient) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Stored model card", "back": "Answer"},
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


def _upload(client: TestClient, payload: dict[str, object]) -> dict[str, object]:
    response = client.post(
        "/v1/exam-plans/grade-models",
        files={
            "file": (
                "calibration.json",
                json.dumps(payload),
                "application/json",
            )
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _user_id(context: AppContext) -> str:
    status = context.local_profile_id()
    return str(status)


def test_upload_list_and_plan_from_a_stored_model(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    user_id = _user_id(context)

    artifact = _upload(client, _payload(user_id))
    assert artifact["personalized"] is True
    assert artifact["source"] == "real"
    assert artifact["label"] == "personalized_calibration"
    assert artifact["total_observations"] == 60
    assert artifact["grade_model"]["personalized"] is True
    assert len(str(artifact["artifact_hash"])) == 64

    listed = client.get("/v1/exam-plans/grade-models")
    assert listed.status_code == 200
    assert [item["artifact_id"] for item in listed.json()] == [
        artifact["artifact_id"]
    ]

    fetched = client.get(
        f"/v1/exam-plans/grade-models/{artifact['artifact_id']}"
    )
    assert fetched.status_code == 200
    assert fetched.json()["artifact_hash"] == artifact["artifact_hash"]

    exam_at = context.clock.now_utc() + timedelta(days=10)
    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "daily_attempt_cap": 100,
            "optimizer": "monte_carlo",
            "grade_model_artifact_id": artifact["artifact_id"],
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    assert plan["request"]["grade_model_artifact_id"] == artifact["artifact_id"]
    assert plan["grade_model"]["personalized"] is True
    assert plan["grade_model"]["source"] == "real"
    assert plan["grade_model"]["label"] == "personalized_calibration"

    replanned = client.post(f"/v1/exam-plans/{plan['plan_id']}/replan")
    assert replanned.status_code == 201, replanned.text
    assert (
        replanned.json()["request"]["grade_model_artifact_id"]
        == artifact["artifact_id"]
    )
    assert replanned.json()["grade_model"]["personalized"] is True


def test_reuploading_the_same_export_reuses_the_stored_model(
    context: AppContext,
    client: TestClient,
) -> None:
    user_id = _user_id(context)
    payload = _payload(user_id)

    first = _upload(client, payload)
    second = _upload(client, payload)

    assert second["artifact_id"] == first["artifact_id"]
    assert len(client.get("/v1/exam-plans/grade-models").json()) == 1


def test_an_unknown_stored_model_is_rejected(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    exam_at = context.clock.now_utc() + timedelta(days=10)

    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "grade_model_artifact_id": str(UUID(int=0)),
        },
    )

    assert created.status_code == 422
    assert created.json()["error"]["code"] == "validation_error"


def test_loading_a_calibration_export_is_local_only(
    database_url: str,
) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="bearer",
    )
    user_id = UserId(uuid4())
    now = datetime.now(UTC)
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=user_id,
                display_name="Hosted",
                is_local=False,
                created_at=now,
                updated_at=now,
            )
        )
        _token_id, token = create_api_token(
            session, user_id, label="hosted", now=now
        )
        session.commit()
    client = TestClient(create_app(context), raise_server_exceptions=False)
    headers = {"Authorization": f"Bearer {token}"}
    try:
        listed = client.get("/v1/exam-plans/grade-models", headers=headers)
        assert listed.status_code == 403
        assert listed.json()["error"]["code"] == "local_only"

        uploaded = client.post(
            "/v1/exam-plans/grade-models",
            headers=headers,
            files={
                "file": (
                    "calibration.json",
                    json.dumps(_payload(str(user_id))),
                    "application/json",
                )
            },
        )
        assert uploaded.status_code == 403
        assert uploaded.json()["error"]["code"] == "local_only"
    finally:
        context.dispose()


def test_a_small_export_returns_a_typed_unavailable_error(
    context: AppContext,
    client: TestClient,
) -> None:
    response = client.post(
        "/v1/exam-plans/grade-models",
        files={
            "file": (
                "calibration.json",
                json.dumps(_payload(_user_id(context), count=10)),
                "application/json",
            )
        },
    )

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "grade_model_unavailable"
    assert error["details"]["warnings"]
