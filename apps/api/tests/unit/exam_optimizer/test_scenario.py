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


def _c_options(
    *,
    mode: str,
    floor: int | None,
    size: int | None = None,
    protect_c: bool | None = None,
):
    config = default_config()
    config["mode"] = mode
    tier = config["tiers"][2]
    tier["floor"] = floor
    if size is not None:
        delta = size - int(tier["size"])
        tier["size"] = size
        tier["unseen_count"] = int(tier["unseen_count"]) - delta
    if protect_c is not None:
        config["protect_c"] = protect_c
    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)
    return build_scenario(
        normalized, cast(Any, SimpleNamespace(subject_id="revision-simulator-test"))
    ).options


def test_tier_c_is_protected_in_the_c_aware_modes() -> None:
    for mode in ("protect_a", "protect_ab_maximize_c"):
        options = _c_options(mode=mode, floor=70)

        assert options.protect_c is True
        assert options.c_floor == 0.7


def test_least_work_ignores_and_clears_tier_c() -> None:
    options = _c_options(mode="protect_ab", floor=70)

    assert options.protect_c is False
    assert options.c_floor is None


def test_tier_c_without_a_target_is_not_protected() -> None:
    options = _c_options(mode="protect_ab_maximize_c", floor=None)

    assert options.protect_c is False
    assert options.c_floor is None


def test_tier_c_without_existing_cards_is_not_protected() -> None:
    options = _c_options(mode="protect_ab_maximize_c", floor=70, size=0)

    assert options.protect_c is False
    assert options.c_floor == 0.7


def test_zero_tier_c_target_is_still_protected() -> None:
    options = _c_options(mode="protect_ab_maximize_c", floor=0)

    assert options.protect_c is True
    assert options.c_floor == 0.0


def test_legacy_tier_c_flag_does_not_change_derivation() -> None:
    enabled = _c_options(mode="protect_ab", floor=70, protect_c=True)
    disabled = _c_options(mode="protect_ab_maximize_c", floor=70, protect_c=False)

    assert enabled.protect_c is False
    assert disabled.protect_c is True


def test_an_empty_recall_target_is_passed_as_none() -> None:
    config = default_config()
    config["tiers"][0]["floor"] = None

    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)
    options = build_scenario(
        normalized,
        cast(Any, SimpleNamespace(subject_id="revision-simulator-test")),
    ).options

    assert options.a_floor is None


def test_follow_up_depth_reaches_the_planner_options() -> None:
    assert _bundle(follow_up_depth=2).options.follow_up_depth == 2


def test_follow_up_depth_defaults_to_zero() -> None:
    assert _bundle().options.follow_up_depth == 0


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
