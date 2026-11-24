"""Scenario controls: per-date caps, total cap, dates, and new-card defaults."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer import (
    ExamPlanRequest,
    ScenarioInvalid,
    build_exam_scenario,
    read_user_settings,
)
from fsrs_cards_api.modules.exam_planning.models import ExamPlanScopeCommand
from fsrs_cards_api.modules.exam_planning.schemas import ExamPlanScopeSchema


def _reviewed_card(client: TestClient) -> UUID:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Controls plan me", "back": "Answer"},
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


def _settings() -> UserSettings:
    return UserSettings(user_id=UserId(uuid4()), timezone="UTC")


def test_scope_defaults_to_no_new_cards() -> None:
    assert ExamPlanScopeSchema().include_new_cards is False
    assert ExamPlanScopeCommand().include_new_cards is False


def test_scenario_maps_caps_dates_and_no_new_cards_policy() -> None:
    now = datetime(2026, 11, 23, 12, tzinfo=UTC)
    first = date(2026, 11, 23)
    second = date(2026, 11, 24)
    request = ExamPlanRequest(
        scenario_id="scenario-controls",
        exam_at=now + timedelta(days=5),
        plan_start_at=now,
        daily_attempt_cap=500,
        daily_attempt_caps={first: 3, second: 4},
        total_attempt_cap=100,
        allowed_study_dates=(first, second),
        blackout_dates=(second,),
    )

    scenario = build_exam_scenario(_settings(), request)

    # The per-date map wins over the scalar cap.
    assert scenario.daily_attempt_cap is None
    assert dict(scenario.daily_attempt_caps or {}) == {first: 3, second: 4}
    assert scenario.total_attempt_cap == 100
    assert scenario.allowed_study_dates == (first, second)
    assert scenario.blackout_dates == (second,)
    assert scenario.new_card_policy.mode == "none"


def test_scenario_keeps_the_scalar_cap_without_a_map() -> None:
    now = datetime(2026, 11, 23, 12, tzinfo=UTC)
    request = ExamPlanRequest(
        scenario_id="scalar-cap",
        exam_at=now + timedelta(days=5),
        plan_start_at=now,
        daily_attempt_cap=250,
    )

    scenario = build_exam_scenario(_settings(), request)

    assert scenario.daily_attempt_cap == 250
    assert scenario.daily_attempt_caps is None


def test_create_and_replan_preserve_scenario_controls(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    now = context.clock.now_utc()
    settings = read_user_settings(
        context.session_factory,
        context.local_profile_lock.user_id(),
    )
    today = settings.calendar.study_day(now).value.isoformat()
    exam_at = now + timedelta(days=10)

    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "daily_attempt_cap": 100,
            "daily_attempt_caps": {today: 50},
            "total_attempt_cap": 100,
            "allowed_study_dates": [today],
            "blackout_dates": ["2020-01-01"],
            "optimizer": "greedy",
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()

    payload = plan["request"]
    assert payload["daily_attempt_caps"] == {today: 50}
    assert payload["total_attempt_cap"] == 100
    assert payload["allowed_study_dates"] == [today]
    assert payload["blackout_dates"] == ["2020-01-01"]
    # The per-date map is authoritative, so the scalar cap is not stored.
    assert plan["daily_attempt_cap"] is None
    assert payload["scope"]["include_new_cards"] is False

    replanned = client.post(f"/v1/exam-plans/{plan['plan_id']}/replan")
    assert replanned.status_code == 201, replanned.text
    replanned_payload = replanned.json()["request"]
    assert replanned_payload["daily_attempt_caps"] == {today: 50}
    assert replanned_payload["total_attempt_cap"] == 100
    assert replanned_payload["allowed_study_dates"] == [today]
    assert replanned_payload["blackout_dates"] == ["2020-01-01"]
    assert replanned_payload["scope"]["include_new_cards"] is False


def test_sparse_per_date_caps_are_rejected(
    context: AppContext,
    client: TestClient,
) -> None:
    _reviewed_card(client)
    now = context.clock.now_utc()
    settings = read_user_settings(
        context.session_factory,
        context.local_profile_lock.user_id(),
    )
    today = settings.calendar.study_day(now)
    tomorrow = settings.calendar.add_days(today, 1)
    response = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": (now + timedelta(days=10)).isoformat(),
            "daily_attempt_caps": {today.value.isoformat(): 50},
            "allowed_study_dates": [
                today.value.isoformat(),
                tomorrow.value.isoformat(),
            ],
            "optimizer": "greedy",
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_parent_tag_scope_includes_nested_tags(
    context: AppContext,
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Nested tag card", "back": "Answer"},
            "tags": ["parent::child"],
        },
    )
    assert note.status_code == 201, note.text
    card_id = note.json()["cards"][0]["card_id"]
    reviewed = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": card_id, "rating": 4},
    )
    assert reviewed.status_code == 200, reviewed.text

    exam_at = context.clock.now_utc() + timedelta(days=10)
    created = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "tags": ["parent"],
            "optimizer": "greedy",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["predictions"]["eligible_cards"] == 1


def test_scenario_rejects_a_window_over_twelve_months() -> None:
    now = datetime(2026, 11, 24, 12, tzinfo=UTC)
    request = ExamPlanRequest(
        scenario_id="long-window",
        exam_at=now + timedelta(days=367),
        plan_start_at=now,
    )
    with pytest.raises(ScenarioInvalid, match="12 months"):
        build_exam_scenario(_settings(), request)


def test_scenario_accepts_a_twelve_month_window() -> None:
    now = datetime(2026, 11, 24, 12, tzinfo=UTC)
    request = ExamPlanRequest(
        scenario_id="twelve-months",
        exam_at=now + timedelta(days=366),
        plan_start_at=now,
    )
    scenario = build_exam_scenario(_settings(), request)
    assert scenario.exam_at == now + timedelta(days=366)


def test_exam_beyond_twelve_months_is_rejected(
    context: AppContext,
    client: TestClient,
) -> None:
    exam_at = context.clock.now_utc() + timedelta(days=367)
    response = client.post(
        "/v1/exam-plans",
        json={"exam_at": exam_at.isoformat()},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert "12 months" in response.json()["error"]["message"]


def test_negative_total_cap_is_rejected(
    context: AppContext,
    client: TestClient,
) -> None:
    exam_at = context.clock.now_utc() + timedelta(days=10)
    response = client.post(
        "/v1/exam-plans",
        json={
            "exam_at": exam_at.isoformat(),
            "total_attempt_cap": -1,
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
