"""Unit tests for the revision adapter's validation and preset defaults."""

from __future__ import annotations

import copy
from typing import Any

import pytest

from fsrs_cards_api.infrastructure.exam_optimizer.revision import (
    RevisionRequestInvalid,
    available_workers,
    generic_preset,
    require_worker_count,
    validate_payload,
)


def _request() -> dict[str, Any]:
    return {
        "schema_version": "0.1.0",
        "scenario": {
            "schema_version": "0.1.0",
            "scenario_id": "unit",
            "exam_at": "2027-03-05T04:00:00+00:00",
            "plan_start_at": "2027-03-01T04:00:00+00:00",
            "time_zone": "UTC",
            "day_start_hour": 4,
            "daily_attempt_cap": 10,
        },
        "collection": {
            "tiers": [
                {"studied": 4, "unseen": 0, "recall_target": 0.95},
                {"studied": 4, "unseen": 0, "recall_target": 0.85},
                {"studied": 4, "unseen": 0, "recall_target": None},
            ],
            "preset": generic_preset(),
            "subject_id": "subject",
            "deck_weights": [5.0, 5.0],
        },
        "options": {"search_rollouts": 1, "validation_rollouts": 1, "seed": 194},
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


def test_generic_preset_carries_fsrs6_weights() -> None:
    preset = generic_preset()
    assert len(preset["parameters"]) == 21  # type: ignore[arg-type]
    assert preset["enable_fuzzing"] is False
    assert preset["preset_id"] == "00000000-0000-0000-0000-00000000005a"


def test_validate_payload_accepts_a_bounded_request() -> None:
    validate_payload(_request())


@pytest.mark.parametrize("tier", [0, 1, 2])
def test_validate_payload_accepts_unseen_above_studied(tier: int) -> None:
    payload = _request()
    payload["collection"]["tiers"][tier]["unseen"] = 5
    validate_payload(payload)


def test_validate_payload_rejects_short_deck_weights() -> None:
    payload = _request()
    payload["collection"]["deck_weights"] = [1.0]
    with pytest.raises(RevisionRequestInvalid, match="two weights"):
        validate_payload(payload)


def test_validate_payload_rejects_an_unsupported_schema_version() -> None:
    payload = _request()
    payload["schema_version"] = "9.9.9"
    with pytest.raises(RevisionRequestInvalid, match="schema_version"):
        validate_payload(payload)


def test_validate_payload_requires_recall_at() -> None:
    payload = _request()
    del payload["recall_at"]
    with pytest.raises(RevisionRequestInvalid, match="recall_at"):
        validate_payload(payload)


def test_validate_payload_rejects_a_long_revision_window() -> None:
    payload = _request()
    payload["scenario"]["exam_at"] = "2028-02-29T04:00:00+00:00"
    validate_payload(payload)
    payload["scenario"]["exam_at"] = "2028-03-01T04:00:00+00:00"
    with pytest.raises(RevisionRequestInvalid, match="365 days"):
        validate_payload(payload)


@pytest.mark.parametrize("goal", ["start", "frontier"])
def test_start_offset_uses_the_365_day_app_limit(goal: str) -> None:
    payload = _request()
    payload["reverse"] = {"goal": goal, "days_before_exam": [31, 365]}
    validate_payload(payload)
    payload["reverse"]["days_before_exam"] = [366]
    with pytest.raises(RevisionRequestInvalid, match="between 1 and 365"):
        validate_payload(payload)


def test_validate_payload_rejects_an_oversized_collection() -> None:
    payload = _request()
    payload["collection"]["tiers"][0]["studied"] = 200_001
    with pytest.raises(RevisionRequestInvalid, match="200000"):
        validate_payload(payload)


def test_validate_payload_rejects_too_many_rollouts() -> None:
    payload = _request()
    payload["options"]["search_rollouts"] = 21
    with pytest.raises(RevisionRequestInvalid, match="search_rollouts"):
        validate_payload(payload)


def test_validate_payload_rejects_repeated_strategies() -> None:
    payload = copy.deepcopy(_request())
    payload["strategies"] = ["NO_REVIEWS", "NO_REVIEWS"]
    with pytest.raises(RevisionRequestInvalid, match="repeat"):
        validate_payload(payload)


def test_validate_payload_rejects_oversized_reverse_grid() -> None:
    payload = _request()
    payload["reverse"] = {"goal": "workload", "daily_caps": list(range(13))}
    with pytest.raises(RevisionRequestInvalid, match="12 candidates"):
        validate_payload(payload)


def test_worker_count_is_limited_to_the_page_choices() -> None:
    assert require_worker_count(1) == 1
    with pytest.raises(RevisionRequestInvalid, match="workers"):
        require_worker_count(2)


def test_a_frozen_build_offers_only_one_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.frozen", True, raising=False)
    assert available_workers() == ((1,), 1)


def test_a_source_run_offers_one_four_and_eight_workers() -> None:
    assert available_workers() == ((1, 4, 8), 8)
