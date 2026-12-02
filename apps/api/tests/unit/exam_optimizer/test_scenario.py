"""Scenario mapping: reassessment settings reach the planner options."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.scenario import build_scenario

OBSERVED = datetime(2026, 12, 1, 12, tzinfo=UTC)


def _bundle(**overrides: Any):
    config = default_config()
    config.update(overrides)
    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)
    snapshot = cast(Any, SimpleNamespace(subject_id="revision-simulator-test"))
    return build_scenario(normalized, snapshot)


def test_testable_reassessment_reaches_fully_optimized_plans() -> None:
    options = _bundle(testable_relearning_after=2).options

    assert options.reassess_testable_relearning is True
    assert options.testable_relearning_after == 2
    assert options.relearning_thresholds[3] == 2


def test_testable_reassessment_is_off_without_fully_optimized() -> None:
    options = _bundle(
        strategies=["regular_fsrs"], testable_relearning_after=2
    ).options

    assert options.reassess_testable_relearning is False
    assert 3 not in options.relearning_thresholds


def test_testable_reassessment_is_off_at_zero() -> None:
    options = _bundle(testable_relearning_after=0).options

    assert options.reassess_testable_relearning is False


def test_testable_reassessment_works_for_backward_plans() -> None:
    options = _bundle(
        strategies=["no_reviews"],
        reverse={"goal": "workload", "daily_caps": [100]},
        testable_relearning_after=2,
    ).options

    assert options.reassess_testable_relearning is True
    assert options.relearning_thresholds[3] == 2


def test_testable_reassessment_is_gated_by_protection_mode() -> None:
    options = _bundle(mode="protect_ab", testable_relearning_after=2).options

    assert options.reassess_testable_relearning is True
    assert 3 not in options.relearning_thresholds


def test_high_yield_reassessment_is_available_in_protect_a() -> None:
    options = _bundle(mode="protect_a", high_yield_relearning_after=1).options

    assert options.relearning_thresholds[2] == 1


def test_testable_immediate_threshold_maps_to_zero() -> None:
    options = _bundle(testable_relearning_after="immediate").options

    assert options.reassess_testable_relearning is True
    assert options.testable_relearning_after == 0


def test_tier_c_protection_reaches_the_planner() -> None:
    config = default_config()
    config["tiers"][2]["floor"] = 70
    config["protect_c"] = True

    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)
    options = build_scenario(
        normalized,
        cast(Any, SimpleNamespace(subject_id="revision-simulator-test")),
    ).options

    assert _bundle().options.protect_c is False
    assert options.protect_c is True
    assert options.c_floor == 0.7


def test_an_empty_recall_target_is_passed_as_none() -> None:
    config = default_config()
    config["tiers"][0]["floor"] = None

    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)
    options = build_scenario(
        normalized,
        cast(Any, SimpleNamespace(subject_id="revision-simulator-test")),
    ).options

    assert options.a_floor is None


def test_intake_searches_opt_into_new_starts() -> None:
    intake = _bundle(
        strategies=["no_reviews"],
        reverse={"goal": "intake", "intake_search": "manual", "new_caps": [0]},
    ).options
    workload = _bundle(
        strategies=["no_reviews"],
        reverse={"goal": "workload", "daily_caps": [100]},
    ).options

    assert intake.maximize_new_starts is True
    assert workload.maximize_new_starts is False
