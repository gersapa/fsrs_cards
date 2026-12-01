"""The hybrid baseline never reassesses relearning cards."""

from __future__ import annotations

from revision_planner import Options

from fsrs_cards_api.infrastructure.exam_optimizer.runner import _without_relearning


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
