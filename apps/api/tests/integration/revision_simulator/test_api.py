"""Revision Simulator job API: defaults, create, poll, and failures."""

from __future__ import annotations

import time
from datetime import date, timedelta
from typing import Any

from fastapi.testclient import TestClient

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer.config import default_config
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)


def _tiny_request(**overrides: Any) -> dict[str, Any]:
    config = default_config()
    config.update(
        collection_size=24,
        days=2,
        cap=50,
        strategies=["regular_fsrs"],
        scoring_workers=1,
        rollouts=1,
        seed=7,
        # Keep the exam far enough out that the requested revision window fits;
        # a fixed date expires as the suite ages.
        exam=(date.today() + timedelta(days=10)).isoformat() + "T08:30",
    )
    for tier, size in zip(config["tiers"], (4, 8, 12), strict=True):
        tier["size"] = size
        tier["unseen_count"] = 0
    config.update(overrides)
    return config


def _wait(client: TestClient, job_id: str, timeout: float = 120.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        response = client.get(f"/v1/revision-simulations/{job_id}")
        assert response.status_code == 200, response.text
        body = response.json()
        if body["status"] in ("succeeded", "failed", "cancelled"):
            return body
        time.sleep(0.2)
    raise AssertionError(f"Job {job_id} did not finish within {timeout} seconds")


def _seed_reviewed_card(
    client: TestClient, context: AppContext, tier: str = "a"
) -> None:
    decks = client.get("/v1/decks").json()
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": decks[0]["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "importance_tier": tier,
        },
    )
    assert created.status_code == 201, created.text
    user = context.local_profile_id()
    state = context.session_service.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(),
            settings=SessionSettings(randomization_mode="off"),
            seed=42,
        ),
    )
    item = state.next_item
    assert item is not None
    context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            expected_version=item.card.version,
            review_log_id=None,
        ),
    )


def _run(
    client: TestClient,
    request: dict[str, Any],
    source: str = "synthetic",
) -> dict[str, Any]:
    created = client.post(
        "/v1/revision-simulations",
        json={"source": source, "request": request, "workers": 1},
    )
    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job.get("error")
    return job["result"]


def test_defaults_serves_both_sources(client: TestClient) -> None:
    response = client.get("/v1/revision-simulations/defaults")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["schema_version"] == 1
    assert body["settings"]["default_unseen_percent"] == 50
    assert body["synthetic"]["collection_size"] == 20000
    assert body["profile"]["source"] == "profile"
    assert body["profile_available"] is False
    assert "Simulator defaults" in body["profile_notice"]
    assert body["source"] == "synthetic"
    assert body["scoring_workers"] == [1, 4, 8]


def test_create_runs_synthetic_job(client: TestClient) -> None:
    created = client.post(
        "/v1/revision-simulations",
        json={
            "source": "synthetic",
            "request": _tiny_request(),
            "workers": 1,
        },
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    assert job["source"] == "synthetic"
    assert job["progress"] == 1.0
    assert [stage["state"] for stage in job["stages"]] == ["done"]
    assert job["stage"]["label"] == "regular fsrs"
    assert job["overall"]["completed_stages"] == 1
    assert job["overall"]["total_stages"] == 1
    assert job["cancel_requested"] is False
    result = job["result"]
    assert result["source"] == "synthetic"
    assert result["requested_source"] == "synthetic"
    assert result["synthetic"] is True
    assert result["pre_revision"] is None
    assumption = result["pre_revision_assumption"]
    assert assumption["status"] == "synthetic"
    assert assumption["requested"] == "regular_fsrs"
    assert assumption["effective"] == "no_study"
    assert assumption["applied"] is False
    assert set(result["results"]) == {"regular_fsrs"}
    assert result["snapshot_fingerprint"]


def test_cancel_returns_a_terminal_job_unchanged(client: TestClient) -> None:
    created = client.post(
        "/v1/revision-simulations",
        json={
            "source": "synthetic",
            "request": _tiny_request(),
            "workers": 1,
        },
    )
    assert created.status_code == 202, created.text
    job_id = created.json()["job_id"]
    finished = _wait(client, job_id)

    response = client.post(f"/v1/revision-simulations/{job_id}/cancel")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == finished["status"] == "succeeded"
    assert body["cancel_requested"] is False


def test_protected_tier_without_existing_cards_is_skipped(client: TestClient) -> None:
    request = _tiny_request(collection_size=20)
    for tier, size in zip(request["tiers"], (0, 8, 12), strict=True):
        tier["size"] = size
        tier["unseen_count"] = 0

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    result = job["result"]
    assert result["initial"][0]["existing"] == 0
    assert result["effective_inputs"]["study"]["protected_tiers"] == [2]


def test_testable_reassessment_reaches_the_planner(client: TestClient) -> None:
    request = _tiny_request(
        strategies=["fully_optimized"],
        protection_timing="day_one",
        testable_relearning_after=2,
    )

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    options = job["result"]["effective_inputs"]["study"]["planner_options"]
    assert options["reassess_testable_relearning"] is True
    assert options["testable_relearning_after"] == 2


def test_tier_c_protection_reaches_the_planner(client: TestClient) -> None:
    request = _tiny_request(
        strategies=["fully_optimized"],
        protection_timing="day_one",
    )
    request["tiers"][2]["floor"] = 70

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    study = job["result"]["effective_inputs"]["study"]
    assert study["planner_options"]["protect_c"] is True
    assert study["planner_options"]["c_floor"] == 0.7
    assert study["protected_tiers"] == [1, 2, 3]


def test_empty_tier_c_is_not_protected(client: TestClient) -> None:
    request = _tiny_request(
        strategies=["fully_optimized"],
        protection_timing="day_one",
        collection_size=12,
    )
    for tier, size in zip(request["tiers"], (4, 8, 0), strict=True):
        tier["size"] = size
        tier["unseen_count"] = 0
    request["tiers"][2]["floor"] = 70

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    study = job["result"]["effective_inputs"]["study"]
    assert study["planner_options"]["protect_c"] is False
    assert study["planner_options"]["c_floor"] == 0.7
    assert study["protected_tiers"] == [1, 2]


def test_least_work_ignores_the_tier_c_target(client: TestClient) -> None:
    request = _tiny_request(
        strategies=["fully_optimized"],
        protection_timing="day_one",
        mode="protect_ab",
        protect_c=True,
    )
    request["tiers"][2]["floor"] = 70

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    study = job["result"]["effective_inputs"]["study"]
    assert study["planner_options"]["protect_c"] is False
    assert study["planner_options"]["c_floor"] is None
    assert study["protected_tiers"] == [1, 2]


def test_a_configured_date_cap_survives_the_workload_search(
    client: TestClient,
) -> None:
    cap_day = date.today() + timedelta(days=8)
    request = _tiny_request(
        strategies=["no_reviews"],
        overrides=f"{cap_day.isoformat()}=50",
        reverse={
            "goal": "workload",
            "workload_search": "manual",
            "daily_caps": [1],
        },
    )

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    assert job["result"]["searches"][0]["points"][0]["passed"] is True


def test_intake_search_opts_into_new_starts(client: TestClient) -> None:
    request = _tiny_request(
        strategies=[],
        reverse={
            "goal": "intake",
            "intake_search": "manual",
            "new_caps": [0],
        },
    )

    created = client.post(
        "/v1/revision-simulations",
        json={"source": "synthetic", "request": request, "workers": 1},
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    options = job["result"]["effective_inputs"]["options"]
    assert options["maximize_new_starts"] is True


def test_profile_without_cards_falls_back_to_synthetic(client: TestClient) -> None:
    created = client.post(
        "/v1/revision-simulations",
        json={
            "source": "profile",
            "request": _tiny_request(),
            "workers": 1,
        },
    )

    assert created.status_code == 202, created.text
    job = _wait(client, created.json()["job_id"])
    assert job["status"] == "succeeded", job
    assert job["source"] == "profile"
    result = job["result"]
    assert result["requested_source"] == "profile"
    assert result["source"] == "synthetic"
    assert result["synthetic"] is True
    assert "no active cards" in result["notice"]


def test_follow_up_depth_reaches_the_planner(client: TestClient) -> None:
    result = _run(client, _tiny_request(follow_up_depth=2))

    options = result["effective_inputs"]["study"]["planner_options"]
    assert options["follow_up_depth"] == 2


def test_invalid_follow_up_depth_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/revision-simulations",
        json={
            "source": "synthetic",
            "request": _tiny_request(follow_up_depth=3),
            "workers": 1,
        },
    )

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "revision_request_invalid"


def test_invalid_request_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/revision-simulations",
        json={
            "source": "synthetic",
            "request": _tiny_request(zone="Not/AZone"),
            "workers": 1,
        },
    )

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "revision_request_invalid"


def test_unknown_job_is_not_found(client: TestClient) -> None:
    response = client.get("/v1/revision-simulations/missing")

    assert response.status_code == 404, response.text
    assert response.json()["error"]["code"] == "revision_job_not_found"


def test_profile_run_uses_the_library(
    client: TestClient, context: AppContext
) -> None:
    decks = client.get("/v1/decks").json()
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": decks[0]["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "importance_tier": "a",
        },
    )
    assert created.status_code == 201, created.text
    user = context.local_profile_id()
    state = context.session_service.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(),
            settings=SessionSettings(randomization_mode="off"),
            seed=42,
        ),
    )
    item = state.next_item
    assert item is not None
    context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            expected_version=item.card.version,
            review_log_id=None,
        ),
    )
    exam = (date.today() + timedelta(days=10)).isoformat() + "T08:30"
    request = _tiny_request(exam=exam, mode="protect_a")
    response = client.post(
        "/v1/revision-simulations",
        json={"source": "profile", "request": request, "workers": 1},
    )

    assert response.status_code == 202, response.text
    job = _wait(client, response.json()["job_id"])
    assert job["status"] == "succeeded", job.get("error")
    result = job["result"]
    assert result["requested_source"] == "profile"
    assert result["source"] == "profile"
    assert result["synthetic"] is False
    assert result["initial"][0]["existing"] == 1
    assert set(result["results"]) == {"regular_fsrs"}
    study = result["effective_inputs"]["study"]
    assert study["planner_options"]["protect_c"] is False
    assert study["protected_tiers"] == [1]
    assert result["pre_revision"] == study["pre_revision"]
    assert result["pre_revision"]["strategy"] == "regular_fsrs"
    assert result["pre_revision"]["daily_attempt_cap"] == 50
    assert result["pre_revision"]["new_cards_per_day"] == 50
    assert result["pre_revision"]["to"]
    assumption = result["pre_revision_assumption"]
    assert assumption == study["pre_revision_assumption"]
    assert assumption["status"] == "projected"
    assert assumption["effective"] == "regular_fsrs"
    assert assumption["applied"] is True


def test_profile_forward_no_study_holds_the_snapshot(
    client: TestClient, context: AppContext
) -> None:
    _seed_reviewed_card(client, context)
    exam = (date.today() + timedelta(days=10)).isoformat() + "T08:30"
    base = _tiny_request(exam=exam, mode="protect_a")

    no_study = _run(
        client, {**base, "pre_revision": "no_study"}, source="profile"
    )
    regular = _run(
        client, {**base, "pre_revision": "regular_fsrs"}, source="profile"
    )

    assert no_study["pre_revision"] is None
    assert no_study["pre_revision_assumption"]["status"] == "no_study"
    assert no_study["pre_revision_assumption"]["applied"] is False
    assert regular["pre_revision"]["strategy"] == "regular_fsrs"
    assert regular["pre_revision_assumption"]["status"] == "projected"
    assert regular["pre_revision_assumption"]["applied"] is True


def test_profile_backward_workload_uses_the_shared_assumption(
    client: TestClient, context: AppContext
) -> None:
    _seed_reviewed_card(client, context)
    exam = (date.today() + timedelta(days=10)).isoformat() + "T08:30"
    base = _tiny_request(
        exam=exam,
        strategies=[],
        reverse={
            "goal": "workload",
            "workload_search": "manual",
            "daily_caps": [50],
        },
    )

    no_study = _run(
        client, {**base, "pre_revision": "no_study"}, source="profile"
    )
    regular = _run(
        client, {**base, "pre_revision": "regular_fsrs"}, source="profile"
    )

    assert no_study["pre_revision_assumption"]["status"] == "no_study"
    assert regular["pre_revision_assumption"]["status"] == "projected"
    assert (
        no_study["effective_inputs"]["observed_at"]
        != regular["effective_inputs"]["observed_at"]
    )


def test_profile_catch_up_reports_the_fixed_regular_replay(
    client: TestClient, context: AppContext
) -> None:
    _seed_reviewed_card(client, context)
    exam_day = date.today() + timedelta(days=10)
    base = _tiny_request(
        exam=exam_day.isoformat() + "T08:30",
        strategies=[],
        reverse={
            "goal": "catch_up",
            "workload_search": "manual",
            "daily_caps": [50],
            "as_of": (exam_day - timedelta(days=1)).isoformat(),
            "missed_dates": [],
        },
    )

    result = _run(
        client, {**base, "pre_revision": "no_study"}, source="profile"
    )

    assumption = result["pre_revision_assumption"]
    assert assumption["status"] == "catch_up_fixed"
    assert assumption["requested"] == "no_study"
    assert assumption["effective"] == "regular_fsrs"


def test_backward_start_uses_the_shared_pre_revision_value(
    client: TestClient,
) -> None:
    exam = (date.today() + timedelta(days=10)).isoformat() + "T08:30"
    base = _tiny_request(
        exam=exam,
        strategies=[],
        reverse={
            "goal": "start",
            "start_search": "manual",
            "days_before_exam": [2],
        },
    )

    no_study = _run(
        client, {**base, "pre_revision": "no_study"}, source="synthetic"
    )
    regular = _run(
        client, {**base, "pre_revision": "regular_fsrs"}, source="synthetic"
    )

    assert no_study["pre_revision_assumption"]["status"] == "search"
    assert no_study["pre_revision_assumption"]["effective"] == "no_study"
    assert regular["pre_revision_assumption"]["status"] == "search"
    assert regular["pre_revision_assumption"]["effective"] == "regular_fsrs"


def test_profile_uses_live_tier_c_cards_for_protection(
    client: TestClient, context: AppContext
) -> None:
    decks = client.get("/v1/decks").json()
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": decks[0]["deck_id"],
            "fields": {"front": "C question", "back": "C answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    user = context.local_profile_id()
    state = context.session_service.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(),
            settings=SessionSettings(randomization_mode="off"),
            seed=42,
        ),
    )
    item = state.next_item
    assert item is not None
    context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            expected_version=item.card.version,
            review_log_id=None,
        ),
    )
    request = _tiny_request(mode="protect_ab_maximize_c")
    # The stale request says Tier C has no studied cards; the live profile has one.
    for tier, (size, unseen) in zip(
        request["tiers"], ((4, 0), (8, 0), (0, 12)), strict=True
    ):
        tier["size"] = size
        tier["unseen_count"] = unseen
    request["tiers"][2]["floor"] = 70

    response = client.post(
        "/v1/revision-simulations",
        json={"source": "profile", "request": request, "workers": 1},
    )

    assert response.status_code == 202, response.text
    job = _wait(client, response.json()["job_id"])
    assert job["status"] == "succeeded", job.get("error")
    study = job["result"]["effective_inputs"]["study"]
    assert study["planner_options"]["protect_c"] is True
    assert study["planner_options"]["c_floor"] == 0.7
    assert study["protected_tiers"] == [3]
