"""End-to-end tests for the Revision Simulator job API."""

from __future__ import annotations

import time
from typing import Any

from fastapi.testclient import TestClient

from fsrs_cards_api.infrastructure.exam_optimizer.revision import generic_preset

TIMEOUT_SECONDS = 180.0


def _request() -> dict[str, Any]:
    return {
        "schema_version": "0.1.0",
        "scenario": {
            "schema_version": "0.1.0",
            "scenario_id": "integration-tiny",
            "exam_at": "2027-03-05T04:00:00+00:00",
            "plan_start_at": "2027-03-01T04:00:00+00:00",
            "time_zone": "UTC",
            "day_start_hour": 4,
            "daily_attempt_cap": 10,
        },
        "collection": {
            "tiers": [
                {
                    "studied": 4,
                    "unseen": 0,
                    "recall_target": 0.95,
                    "stability_days": 120,
                    "difficulty": 5,
                    "importance_weight": 2,
                    "new_recall_goal": 0,
                    "coverage_goal": 0,
                    "allow_extra_new": False,
                },
                {
                    "studied": 4,
                    "unseen": 0,
                    "recall_target": 0.85,
                    "stability_days": 120,
                    "difficulty": 5,
                    "importance_weight": 1,
                    "new_recall_goal": 0,
                    "coverage_goal": 0,
                    "allow_extra_new": False,
                },
                {
                    "studied": 4,
                    "unseen": 0,
                    "recall_target": None,
                    "stability_days": 120,
                    "difficulty": 5,
                    "importance_weight": 1,
                    "new_recall_goal": 0,
                    "coverage_goal": 0,
                    "allow_extra_new": False,
                },
            ],
            "preset": generic_preset(),
            "subject_id": "00000000-0000-0000-0000-000000000001",
            "deck_ids": ["mock-deck-a", "mock-deck-b"],
            "deck_weights": [5.0, 5.0],
        },
        "options": {
            "mode": "protect_ab_maximize_c",
            "missed_fraction": 0.0,
            "missed_days": None,
            "pattern": "both",
            "minimum_joint_success": 1.0,
            "attempt_seconds": 12,
            "search_rollouts": 1,
            "validation_rollouts": 1,
            "seed": 194,
            "protect_c": False,
            "additional_new_tiers": [],
            "regular_new_per_day": 0,
            "new_minimum_recalls": [0.0, 0.0, 0.0],
            "coverage_minimum_recalls": [0.0, 0.0, 0.0],
            "maximize_new_starts": False,
            "allowed_new_tiers": None,
            "fixed_protection_quota": None,
            "reassess_vital_relearning": False,
            "vital_relearning_after": 3,
            "reassess_high_yield_relearning": False,
            "high_yield_relearning_after": 1,
            "timing_search": "soo",
        },
        "strategies": [
            "NO_REVIEWS",
            "REGULAR_FSRS",
            "FSRS_PLUS_OPTIMIZED",
            "FULLY_OPTIMIZED",
        ],
        "reverse": None,
        "recall_at": None,
        "card_sample_per_tier": 1,
    }


def _wait(client: TestClient, job_id: str) -> dict[str, Any]:
    deadline = time.monotonic() + TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        response = client.get(f"/v1/revision-simulations/{job_id}")
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        if body["status"] in ("succeeded", "failed"):
            return body
        time.sleep(0.1)
    raise AssertionError("revision simulation did not finish before the timeout")


def _run(client: TestClient, request: dict[str, Any]) -> dict[str, Any]:
    response = client.post("/v1/revision-simulations", json=request, params={"workers": 1})
    assert response.status_code == 202, response.text
    return _wait(client, response.json()["job_id"])


def test_defaults_use_the_profile_preset_and_calendar(client: TestClient) -> None:
    response = client.get("/v1/revision-simulations/defaults")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["workers"] == [1, 4, 8]
    assert body["default_workers"] == 8
    request = body["request"]
    assert request["schema_version"] == "0.1.0"
    assert len(request["collection"]["preset"]["parameters"]) == 21
    assert request["scenario"]["time_zone"]
    assert 0 <= request["scenario"]["day_start_hour"] <= 23


def test_a_forward_simulation_returns_the_library_payload(client: TestClient) -> None:
    body = _run(client, _request())
    assert body["status"] == "succeeded", body
    assert body["progress"] == 1.0
    result = body["result"]
    assert result["scenario_id"] == "integration-tiny"
    assert result["engine_id"] == "revision_planner"
    assert len(result["strategies"]) == 4
    assert result["card_comparison"] is not None
    assert result["warnings"]


def test_identical_requests_return_identical_results(client: TestClient) -> None:
    first = _run(client, _request())
    second = _run(client, _request())
    assert first["result"] == second["result"]


def test_a_backward_search_returns_candidates(client: TestClient) -> None:
    request = _request()
    request["strategies"] = []
    request["card_sample_per_tier"] = 0
    request["reverse"] = {
        "goal": "workload",
        "daily_caps": [5],
        "days_before_exam": [1, 2],
        "new_caps": [0],
        "pre_revision": "no_study",
    }
    body = _run(client, request)
    assert body["status"] == "succeeded", body
    assert body["result"]["reverse"] is not None


def test_backward_start_can_test_365_days_in_a_31_day_scenario(client: TestClient) -> None:
    request = _request()
    request["scenario"]["plan_start_at"] = "2027-03-01T04:00:00+00:00"
    request["scenario"]["exam_at"] = "2027-04-01T04:00:00+00:00"
    request["scenario"]["daily_attempt_cap"] = 0
    request["collection"]["tiers"][2]["unseen"] = 9
    request["strategies"] = []
    request["card_sample_per_tier"] = 0
    request["reverse"] = {
        "goal": "start",
        "daily_caps": [0],
        "days_before_exam": [31, 365],
        "new_caps": [0],
        "pre_revision": "no_study",
    }
    body = _run(client, request)
    assert body["status"] == "succeeded", body
    points = body["result"]["reverse"]["search"]["points"]
    assert [point["calendar_days_before_exam"] for point in points] == [31, 365]


def test_an_invalid_request_uses_the_error_envelope(client: TestClient) -> None:
    request = _request()
    request["collection"]["tiers"][2]["unseen"] = -1
    response = client.post("/v1/revision-simulations", json=request)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "revision_request_invalid"


def test_an_unknown_job_is_not_found(client: TestClient) -> None:
    response = client.get("/v1/revision-simulations/does-not-exist")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "revision_job_not_found"


def test_workers_produce_identical_results(client: TestClient) -> None:
    first = _run(client, _request())
    assert first["status"] == "succeeded", first
    response = client.post(
        "/v1/revision-simulations", json=_request(), params={"workers": 8}
    )
    assert response.status_code == 202, response.text
    second = _wait(client, response.json()["job_id"])
    assert second["status"] == "succeeded", second
    assert second["result"] == first["result"]
