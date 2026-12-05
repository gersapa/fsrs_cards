"""The consolidated defaults document and its validation."""

from __future__ import annotations

import pytest
from revision_planner import MAX_FOLLOW_UP_DEPTH

from fsrs_cards_api.infrastructure.exam_optimizer.settings import (
    default_scenario,
    default_tiers,
    integer,
    settings_document,
    tier_split,
    validate_numbers,
)


def test_document_matches_fsrs2000_defaults() -> None:
    document = settings_document()

    assert document["schema_version"] == 1
    assert document["settings"]["default_unseen_percent"] == 50
    assert document["default"]["zone"] == "America/Denver"
    assert document["default"]["retention"] == 80
    assert document["default"]["learning"] == "10m, 2h"
    scenario = document["default_scenario"]
    assert scenario["collection_size"] == 20000
    assert scenario["exam"] == "2027-10-14T08:30"
    assert scenario["strategies"] == [
        "no_reviews",
        "regular_fsrs",
        "fsrs_plus_optimized",
        "fully_optimized",
    ]
    assert scenario["testable_relearning_after"] == 0
    assert scenario["pre_revision"] == "regular_fsrs"
    assert document["choices"]["pre_revision"] == ["no_study", "regular_fsrs"]
    assert "pre_revision" not in document["settings"]["backward"]
    assert document["choices"]["goal"] == [
        "workload",
        "start",
        "catch_up",
        "intake",
        "frontier",
    ]


def test_follow_up_depth_bound_matches_the_planner_limit() -> None:
    document = settings_document()
    spec = document["settings"]["scenario"]["follow_up_depth"]

    assert spec["min"] == 0
    assert spec["max"] == MAX_FOLLOW_UP_DEPTH


def test_tier_split_uses_one_three_four() -> None:
    assert tier_split(20000, 50) == [
        (2500, 1250, 1250),
        (7500, 3750, 3750),
        (10000, 5000, 5000),
    ]


def test_default_scenario_and_tiers_are_independent_copies() -> None:
    first = default_scenario()
    second = default_scenario()
    first["tiers"][0]["size"] = 1

    assert second["tiers"][0]["size"] != 1
    assert default_tiers()[2]["floor"] is None
    assert "protect_c" not in default_scenario()


def test_integer_bounds() -> None:
    assert integer(7, 1, 10, "Value") == 7
    with pytest.raises(ValueError):
        integer("7", 1, 10, "Value")
    with pytest.raises(ValueError):
        integer(0, 1, 10, "Value")
    with pytest.raises(ValueError):
        integer(True, 0, 10, "Value")


def test_validate_numbers_rejects_out_of_range() -> None:
    validate_numbers("scenario", {"days": 10})
    with pytest.raises(ValueError):
        validate_numbers("scenario", {"days": 9999})


def test_testable_relearning_threshold_needs_a_whole_number() -> None:
    validate_numbers("scenario", {"testable_relearning_after": 2})
    for value in (-1, 1.5, True):
        with pytest.raises(ValueError):
            validate_numbers("scenario", {"testable_relearning_after": value})


def test_follow_up_depth_defaults_to_zero() -> None:
    document = settings_document()

    assert document["default_scenario"]["follow_up_depth"] == 0
    assert default_scenario()["follow_up_depth"] == 0


def test_follow_up_depth_needs_a_whole_number_from_zero_to_two() -> None:
    for value in (0, 1, 2):
        validate_numbers("scenario", {"follow_up_depth": value})
    for value in (-1, 3, 1.5, True):
        with pytest.raises(
            ValueError,
            match="follow up depth must be a whole number from 0 to 2.",
        ):
            validate_numbers("scenario", {"follow_up_depth": value})
