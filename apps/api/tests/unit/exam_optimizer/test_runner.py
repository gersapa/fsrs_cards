"""The hybrid baseline never reassesses relearning cards."""

from __future__ import annotations

from typing import Any, cast

from revision_planner import Options

from fsrs_cards_api.infrastructure.exam_optimizer.runner import (
    _stage_plan,
    _strategy_work_weights,
    _without_relearning,
)


class FakePlanner:
    days = list(range(10))

    def _calendars(self) -> list[tuple[str, int]]:
        return [("full", 0), ("scattered", 1), ("final", 1)]


class BrokenPlanner:
    days: list[int] = []

    def _calendars(self) -> list[tuple[str, int]]:
        raise AttributeError("no calendar")


def test_without_relearning_clears_every_tier() -> None:
    options = Options(
        "protect_ab_maximize_c",
        0.95,
        0.85,
        reassess_vital_relearning=True,
        vital_relearning_after=1,
        reassess_high_yield_relearning=True,
        high_yield_relearning_after=1,
        reassess_testable_relearning=True,
        testable_relearning_after=1,
    )

    baseline = _without_relearning(options)

    assert baseline.relearning_thresholds == {}
    assert baseline.reassess_vital_relearning is False
    assert baseline.reassess_high_yield_relearning is False
    assert baseline.reassess_testable_relearning is False


def test_strategy_weights_mirror_the_evaluation_workload() -> None:
    weights = _strategy_work_weights(
        cast(Any, FakePlanner()),
        ("regular_fsrs", "no_reviews"),
        2,
    )

    # 3 calendars * 2 rollouts = 6, plus 2 rollouts * (10 + 9) day runs.
    assert weights == [44, 6]


def test_strategy_weights_fall_back_when_the_calendar_is_unavailable() -> None:
    assert (
        _strategy_work_weights(
            cast(Any, BrokenPlanner()),
            ("regular_fsrs",),
            1,
        )
        is None
    )


def test_stage_plan_emits_one_segment_per_strategy() -> None:
    plan = _stage_plan(
        cast(Any, FakePlanner()),
        ("regular_fsrs", "no_reviews"),
        2,
        None,
    )

    assert plan["mode"] == "forward"
    assert plan["weight_source"] == "planned-work"
    stages = cast(list[dict[str, Any]], plan["stages"])
    assert [stage["index"] for stage in stages] == [1, 2]
    assert [stage["weight"] for stage in stages] == [44, 6]


def test_stage_plan_uses_equal_weights_without_a_calendar() -> None:
    plan = _stage_plan(
        cast(Any, BrokenPlanner()),
        ("regular_fsrs", "no_reviews"),
        1,
        None,
    )

    assert plan["weight_source"] == "equal"
    stages = cast(list[dict[str, Any]], plan["stages"])
    assert [stage["weight"] for stage in stages] == [1, 1]


def test_reverse_emits_a_single_stage() -> None:
    plan = _stage_plan(
        cast(Any, FakePlanner()),
        ("regular_fsrs",),
        1,
        {"goal": "workload"},
    )

    assert plan["mode"] == "reverse"
    stages = cast(list[dict[str, Any]], plan["stages"])
    assert len(stages) == 1
    assert stages[0]["id"] == "backward"
