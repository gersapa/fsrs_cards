"""HTTP planning flow, including staleness resolution."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta

from fastapi.testclient import TestClient

from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService

NOW = datetime.now(UTC)


def _deck_with_notes(content: ContentService, user: object, count: int = 3):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="API plan",
        preset_id=preset_id,
    )
    for index in range(count):
        content.create_note(
            user,  # type: ignore[arg-type]
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=deck.id,
                fields={"front": f"Q{index}", "back": f"A{index}"},
            ),
        )
    return deck


def test_plan_create_latest_replan_and_stale(
    content: ContentService,
    user: object,
    client: TestClient,
) -> None:
    deck = _deck_with_notes(content, user)
    target_at = datetime.combine(
        NOW.date() + timedelta(days=10),
        time(9, 0),
        tzinfo=UTC,
    )
    created = client.post(
        "/v1/plans",
        json={
            "target_at": target_at.isoformat(),
            "target_timezone": "UTC",
            "available_days": 10,
            "blackout_before_target_days": 2,
            "target_retention": 0.9,
            "time_per_day_minutes": 120,
            "scope": {
                "deck_ids": [str(deck.id)],
                "include_new_cards": True,
            },
            "session_time_local": "09:00",
        },
    )
    assert created.status_code == 201, created.text
    plan = created.json()
    assert plan["version"] == 1
    assert plan["forecast"]["coverage"] == 1.0
    assert plan["stale"] is None
    assert len(plan["days"]) == 10
    assert any(
        warning["kind"] == "blackout_reduced_capacity"
        for warning in plan["warnings"]
    )
    plan_id = plan["plan_id"]

    latest = client.get("/v1/plans/latest")
    assert latest.status_code == 200
    assert latest.json()["plan_id"] == plan_id

    versions = client.get("/v1/plans")
    assert versions.status_code == 200
    assert len(versions.json()) == 1

    replanned = client.post(f"/v1/plans/{plan_id}/replan")
    assert replanned.status_code == 200, replanned.text
    assert replanned.json()["version"] == 2

    session = client.post(
        "/v1/sessions",
        json={
            "mode": "filtered",
            "include_new": True,
            "scope": {"deck_ids": [str(deck.id)]},
            "settings": {"randomization_mode": "off"},
            "seed": 12,
        },
    )
    assert session.status_code == 201, session.text
    state = session.json()
    item = state["items"][0]
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": state["session"]["session_id"],
            "card_id": item["card_id"],
            "rating": 3,
        },
    )
    assert reviewed.status_code == 200, reviewed.text

    stale = client.get("/v1/plans/latest").json()
    assert stale["stale"] is not None
    assert stale["stale"]["reason"] == "filtered_review"

    resolved = client.post(
        f"/v1/plans/{plan_id}/stale-resolution",
        json={"resolution": "continue"},
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["stale"]["resolution"] == "continue"


def test_plan_validation_error(client: TestClient) -> None:
    invalid = client.post(
        "/v1/plans",
        json={
            "target_at": NOW.isoformat(),
            "target_timezone": "UTC",
            "available_days": 7,
            "time_per_day_minutes": 0,
        },
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"


def test_plan_rejects_both_start_selectors(client: TestClient) -> None:
    response = client.post(
        "/v1/plans",
        json={
            "target_at": NOW.isoformat(),
            "target_timezone": "UTC",
            "start_day": NOW.date().isoformat(),
            "available_days": 7,
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert "either" in error["message"]


def test_plan_rejects_blackout_larger_than_window(client: TestClient) -> None:
    response = client.post(
        "/v1/plans",
        json={
            "target_at": (NOW + timedelta(days=10)).isoformat(),
            "target_timezone": "UTC",
            "available_days": 7,
            "blackout_before_target_days": 8,
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert "exceeds" in error["message"]
