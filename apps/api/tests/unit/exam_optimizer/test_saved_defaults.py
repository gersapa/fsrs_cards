"""Saved-default folding: the profile mask and synthetic replacement."""

from __future__ import annotations

from datetime import UTC, datetime

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.defaults import (
    merge_saved_default,
)

OBSERVED = datetime(2026, 12, 1, 12, tzinfo=UTC)


def _profile_defaults() -> dict:
    config = default_config()
    config["source"] = "profile"
    config["collection_size"] = 24
    config["day_start_hour"] = 4
    config["retention"] = 80
    config["exam"] = "2026-12-10T08:30"
    for tier, (size, unseen) in zip(
        config["tiers"], ((4, 0), (8, 0), (12, 0)), strict=True
    ):
        tier.update(
            size=size,
            unseen_count=unseen,
            stability=10.0,
            difficulty=5.0,
        )
    return config


def test_profile_mask_keeps_live_collection_values() -> None:
    derived = _profile_defaults()
    saved = default_config()
    saved.update(
        collection_size=100,
        day_start_hour=7,
        retention=90,
        exam="2027-01-05T08:30",
        days=20,
    )
    for tier in saved["tiers"]:
        tier.update(
            size=30,
            unseen_count=5,
            stability=99.0,
            difficulty=9.0,
            floor=90,
        )

    merged = merge_saved_default(derived, saved, "profile")

    assert merged["collection_size"] == 24
    assert merged["day_start_hour"] == 4
    assert merged["retention"] == 90
    assert merged["exam"] == "2027-01-05T08:30"
    assert merged["days"] == 20
    assert [tier["size"] for tier in merged["tiers"]] == [4, 8, 12]
    assert [tier["unseen_count"] for tier in merged["tiers"]] == [0, 0, 0]
    assert [tier["stability"] for tier in merged["tiers"]] == [10.0] * 3
    assert [tier["difficulty"] for tier in merged["tiers"]] == [5.0] * 3
    assert [tier["floor"] for tier in merged["tiers"]] == [90, 90, 90]
    # The derived document is not mutated.
    assert derived["collection_size"] == 24
    assert derived["tiers"][0]["size"] == 4


def test_synthetic_default_replaces_derived_values() -> None:
    derived = default_config()
    derived["days"] = 10
    saved = default_config()
    saved["days"] = 20
    saved["collection_size"] = 999

    merged = merge_saved_default(derived, saved, "synthetic")

    assert merged["days"] == 20
    assert merged["collection_size"] == 999
    assert merged is not saved
    assert derived["days"] == 10


def test_merged_profile_config_normalizes() -> None:
    merged = merge_saved_default(_profile_defaults(), default_config(), "profile")

    normalized = normalize_config(merged, source="profile", observed_at=OBSERVED)

    assert normalized["source"] == "profile"
    assert normalized["observed_at"] == OBSERVED.isoformat()
    assert normalized["collection_size"] == 24


def test_profile_saved_legacy_pre_revision_survives_derived_defaults() -> None:
    saved = default_config()
    saved.pop("pre_revision")
    saved["reverse"] = {"goal": "workload", "pre_revision": "no_study"}

    merged = merge_saved_default(_profile_defaults(), saved, "profile")
    normalized = normalize_config(merged, source="profile", observed_at=OBSERVED)

    assert merged["pre_revision"] == "no_study"
    assert normalized["pre_revision"] == "no_study"
    assert "pre_revision" not in normalized["reverse"]


def test_saved_config_without_pre_revision_defaults_to_regular() -> None:
    saved = default_config()
    saved.pop("pre_revision")

    merged = merge_saved_default(default_config(), saved, "synthetic")
    normalized = normalize_config(merged, source="synthetic", observed_at=OBSERVED)

    assert normalized["pre_revision"] == "regular_fsrs"


def test_saved_config_without_follow_up_depth_defaults_to_zero() -> None:
    saved = default_config()
    saved.pop("follow_up_depth")

    merged = merge_saved_default(default_config(), saved, "synthetic")
    normalized = normalize_config(merged, source="synthetic", observed_at=OBSERVED)

    assert normalized["follow_up_depth"] == 0


def test_a_stored_tier_c_protection_field_is_ignored() -> None:
    saved = default_config()
    saved["protect_c"] = True
    merged = merge_saved_default(default_config(), saved, "synthetic")

    normalized = normalize_config(merged, source="synthetic", observed_at=OBSERVED)

    assert "protect_c" not in normalized
