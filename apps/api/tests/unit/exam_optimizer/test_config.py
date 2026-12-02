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


def test_normalize_backfills_tier_c_protection() -> None:
    config = normalize_config(_config(), source="synthetic", observed_at=OBSERVED)
    assert config["protect_c"] is False

    saved = _config()
    saved.pop("protect_c")
    backfilled = normalize_config(saved, source="synthetic", observed_at=OBSERVED)

    assert backfilled["protect_c"] is False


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
