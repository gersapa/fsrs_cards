"""Request normalization and profile-mode calendar guards."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.errors import RevisionRequestInvalid

OBSERVED = datetime(2026, 11, 30, 12, tzinfo=UTC)


def _config(**overrides: Any) -> dict[str, Any]:
    config = default_config()
    config.update(overrides)
    return config


def test_normalize_stamps_source_and_observed_at() -> None:
    config = normalize_config(_config(), source="profile", observed_at=OBSERVED)

    assert config["source"] == "profile"
    assert config["observed_at"] == OBSERVED.isoformat()
    assert config["day_start_hour"] == 4
    assert config["vital_relearning_after"] == 0
    assert config["testable_relearning_after"] == 0


def test_legacy_tier_c_protection_is_ignored() -> None:
    normalized = normalize_config(
        _config(protect_c=True), source="synthetic", observed_at=OBSERVED
    )

    assert "protect_c" not in normalized
    assert "protect_c" not in normalize_config(
        _config(), source="synthetic", observed_at=OBSERVED
    )


def test_default_pre_revision_is_regular_study() -> None:
    normalized = normalize_config(_config(), source="profile", observed_at=OBSERVED)

    assert normalized["pre_revision"] == "regular_fsrs"


def test_legacy_reverse_pre_revision_folds_to_the_top_level() -> None:
    config = _config(reverse={"goal": "workload", "pre_revision": "no_study"})
    config.pop("pre_revision")
    normalized = normalize_config(
        config,
        source="synthetic",
        observed_at=OBSERVED,
    )

    assert normalized["pre_revision"] == "no_study"
    assert "pre_revision" not in normalized["reverse"]


def test_top_level_pre_revision_wins_over_the_legacy_nested_value() -> None:
    normalized = normalize_config(
        _config(
            pre_revision="regular_fsrs",
            reverse={"goal": "workload", "pre_revision": "no_study"},
        ),
        source="synthetic",
        observed_at=OBSERVED,
    )

    assert normalized["pre_revision"] == "regular_fsrs"
    assert "pre_revision" not in normalized["reverse"]


def test_invalid_legacy_pre_revision_is_ignored() -> None:
    config = _config(reverse={"goal": "workload", "pre_revision": "sometimes"})
    config.pop("pre_revision")
    normalized = normalize_config(
        config,
        source="synthetic",
        observed_at=OBSERVED,
    )

    assert normalized["pre_revision"] == "regular_fsrs"


def test_invalid_top_level_pre_revision_is_rejected() -> None:
    with pytest.raises(RevisionRequestInvalid):
        normalize_config(
            _config(pre_revision="sometimes"),
            source="synthetic",
            observed_at=OBSERVED,
        )


def test_an_empty_recall_target_is_allowed() -> None:
    config = _config()
    config["tiers"][0]["floor"] = None

    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)

    assert normalized["tiers"][0]["floor"] is None


def test_legacy_relearning_flags_are_translated() -> None:
    config = normalize_config(
        _config(reassess_vital_relearning=True),
        source="synthetic",
        observed_at=OBSERVED,
    )
    assert config["vital_relearning_after"] == "immediate"

    config = normalize_config(
        _config(reassess_high_yield_relearning=False, high_yield_relearning_after=2),
        source="synthetic",
        observed_at=OBSERVED,
    )
    assert config["high_yield_relearning_after"] == 0


def test_legacy_testable_relearning_flag_is_translated() -> None:
    config = normalize_config(
        _config(reassess_testable_relearning=True),
        source="synthetic",
        observed_at=OBSERVED,
    )
    assert config["testable_relearning_after"] == "immediate"

    config = normalize_config(
        _config(reassess_testable_relearning=False, testable_relearning_after=2),
        source="synthetic",
        observed_at=OBSERVED,
    )
    assert config["testable_relearning_after"] == 0


def test_testable_relearning_threshold_is_validated() -> None:
    config = normalize_config(
        _config(testable_relearning_after="immediate"),
        source="synthetic",
        observed_at=OBSERVED,
    )
    assert config["testable_relearning_after"] == "immediate"

    for value in (-1, 1.5, True):
        with pytest.raises(ValueError):
            normalize_config(
                _config(testable_relearning_after=value),
                source="synthetic",
                observed_at=OBSERVED,
            )


def test_follow_up_depth_defaults_to_zero_when_missing() -> None:
    config = _config()
    config.pop("follow_up_depth")

    normalized = normalize_config(config, source="synthetic", observed_at=OBSERVED)

    assert normalized["follow_up_depth"] == 0


def test_follow_up_depth_is_validated() -> None:
    for value in (1, 2):
        normalized = normalize_config(
            _config(follow_up_depth=value),
            source="synthetic",
            observed_at=OBSERVED,
        )
        assert normalized["follow_up_depth"] == value

    for value in (-1, 3, 1.5, True):
        with pytest.raises(RevisionRequestInvalid):
            normalize_config(
                _config(follow_up_depth=value),
                source="synthetic",
                observed_at=OBSERVED,
            )


def test_invalid_zone_is_rejected() -> None:
    with pytest.raises(RevisionRequestInvalid):
        normalize_config(
            _config(zone="Not/AZone"), source="synthetic", observed_at=OBSERVED
        )


def test_profile_rejects_an_exam_too_close() -> None:
    with pytest.raises(RevisionRequestInvalid, match="too close"):
        normalize_config(
            _config(exam="2026-12-05T08:30"),
            source="profile",
            observed_at=OBSERVED,
        )


def test_profile_start_search_stays_future_only() -> None:
    with pytest.raises(RevisionRequestInvalid, match="today onward"):
        normalize_config(
            _config(
                days=5,
                exam="2026-12-20T08:30",
                reverse={"goal": "start", "start_max": 40},
            ),
            source="profile",
            observed_at=OBSERVED,
        )


def test_profile_catch_up_uses_planned_future_misses() -> None:
    with pytest.raises(RevisionRequestInvalid, match="from today up to the exam"):
        normalize_config(
            _config(reverse={"goal": "catch_up", "as_of": "2026-11-25"}),
            source="profile",
            observed_at=OBSERVED,
        )
    with pytest.raises(RevisionRequestInvalid, match="today or later"):
        normalize_config(
            _config(
                reverse={
                    "goal": "catch_up",
                    "as_of": "2026-12-05",
                    "missed_dates": ["2026-11-20"],
                }
            ),
            source="profile",
            observed_at=OBSERVED,
        )


def test_synthetic_keeps_past_starts() -> None:
    config = normalize_config(
        _config(
            days=5,
            exam="2026-12-20T08:30",
            reverse={"goal": "start", "start_max": 40},
        ),
        source="synthetic",
        observed_at=OBSERVED,
    )

    assert config["reverse"]["start_max"] == 40
