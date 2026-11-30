"""Adapter for the synthetic revision simulator in ``fsrs-exam-optimizer``.

Only this package may import ``fsrs_exam_optimizer`` (see
``tests/architecture/test_import_boundaries.py``). The adapter turns the wire
payload into the library's typed request, applies the app's resource bounds,
and translates library validation failures into one typed app error.
"""

from __future__ import annotations

import sys
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime
from typing import cast

from fsrs_exam_optimizer import (
    InvalidScenario,
    RevisionRequest,
    RevisionSimulationResult,
    run_revision_simulation,
)
from fsrs_exam_optimizer.adapters.fsrs import FsrsCalendar, default_fsrs6_preset

ProgressCallback = Callable[[str, int, int], None]

ALLOWED_WORKERS: tuple[int, ...] = (1, 4, 8)
DEFAULT_WORKERS = 8
MAX_COLLECTION_SIZE = 200_000
MAX_WINDOW_DAYS = 365
MAX_ROLLOUTS = 20
MAX_SEARCH_GRID = 12
MAX_DAILY_CAP = 5_000
MAX_ATTEMPT_SECONDS = 3_600
MAX_MISSED_DAYS = MAX_WINDOW_DAYS
SUPPORTED_SCHEMA_VERSION = "0.1.0"
GENERIC_PRESET_ID = "00000000-0000-0000-0000-00000000005a"

_STRATEGIES = {
    "NO_REVIEWS",
    "REGULAR_FSRS",
    "FSRS_PLUS_OPTIMIZED",
    "FULLY_OPTIMIZED",
}
_SEARCH_GOALS = {"workload", "start", "catch_up", "intake", "frontier"}


class RevisionRequestInvalid(ValueError):
    """The submitted revision request is malformed or outside app bounds."""


def generic_preset() -> dict[str, object]:
    """The library's generic FSRS-6 preset, used when a profile has none."""
    return default_fsrs6_preset(
        GENERIC_PRESET_ID, desired_retention=0.9, enable_fuzzing=False
    ).to_dict()


def _mapping(value: object, label: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise RevisionRequestInvalid(f"{label} must be a JSON object")
    return cast(Mapping[str, object], value)


def _integer(value: object, label: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise RevisionRequestInvalid(f"{label} must be an integer")
    if not minimum <= value <= maximum:
        raise RevisionRequestInvalid(
            f"{label} must be between {minimum} and {maximum}"
        )
    return value


def _optional_integer(
    value: object, label: str, minimum: int, maximum: int
) -> int | None:
    if value is None:
        return None
    return _integer(value, label, minimum, maximum)


def _sequence(value: object, label: str) -> Sequence[object]:
    if not isinstance(value, (list, tuple)):
        raise RevisionRequestInvalid(f"{label} must be a JSON array")
    return value


def _optional_sequence(value: object, label: str) -> Sequence[object] | None:
    if value is None:
        return None
    return _sequence(value, label)


def _instant(value: object, label: str) -> datetime:
    if not isinstance(value, str):
        raise RevisionRequestInvalid(f"{label} must be an ISO-8601 string")
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as exc:
        raise RevisionRequestInvalid(f"{label} is not a valid ISO-8601 timestamp") from exc
    if parsed.tzinfo is None:
        raise RevisionRequestInvalid(f"{label} must include a timezone")
    return parsed


def _validate_tiers(value: object) -> int:
    tiers = _sequence(value, "collection.tiers")
    if len(tiers) != 3:
        raise RevisionRequestInvalid("collection.tiers must contain exactly three tiers")
    total = 0
    for index, item in enumerate(tiers, 1):
        tier = _mapping(item, f"collection.tiers[{index - 1}]")
        studied = _integer(tier.get("studied", 0), f"tier {index} studied", 0, MAX_COLLECTION_SIZE)
        unseen = _integer(
            tier.get("unseen", 0), f"tier {index} unseen", 0, MAX_COLLECTION_SIZE
        )
        total += studied + unseen
    if total > MAX_COLLECTION_SIZE:
        raise RevisionRequestInvalid(
            f"the synthetic collection must not exceed {MAX_COLLECTION_SIZE} cards"
        )
    return total


def _validate_scenario(value: object) -> None:
    scenario = _mapping(value, "scenario")
    plan_start = _instant(scenario.get("plan_start_at"), "scenario.plan_start_at")
    exam_at = _instant(scenario.get("exam_at"), "scenario.exam_at")
    time_zone = scenario.get("time_zone")
    if not isinstance(time_zone, str):
        raise RevisionRequestInvalid("scenario.time_zone must be a time zone name")
    boundary = _integer(scenario.get("day_start_hour", 4), "scenario.day_start_hour", 0, 23)
    try:
        calendar = FsrsCalendar(time_zone, boundary)
        days = (calendar.study_day(exam_at) - calendar.study_day(plan_start)).days
    except (InvalidScenario, ValueError) as exc:
        raise RevisionRequestInvalid(str(exc)) from exc
    if days < 1:
        raise RevisionRequestInvalid("the revision window must be at least one study day")
    if days > MAX_WINDOW_DAYS:
        raise RevisionRequestInvalid(
            f"the revision window must not exceed {MAX_WINDOW_DAYS} days"
        )
    _optional_integer(
        scenario.get("daily_attempt_cap"), "scenario.daily_attempt_cap", 0, MAX_DAILY_CAP
    )
    caps = scenario.get("daily_attempt_caps")
    if caps is not None:
        for day, cap in _mapping(caps, "scenario.daily_attempt_caps").items():
            _integer(cap, f"daily attempt cap for {day}", 0, MAX_DAILY_CAP)


def _validate_options(value: object) -> None:
    if value is None:
        return
    options = _mapping(value, "options")
    for name in ("search_rollouts", "validation_rollouts"):
        _integer(options.get(name, 2 if name == "search_rollouts" else 8), name, 1, MAX_ROLLOUTS)
    _integer(options.get("attempt_seconds", 12), "attempt_seconds", 1, MAX_ATTEMPT_SECONDS)
    _optional_integer(options.get("missed_days"), "missed_days", 0, MAX_MISSED_DAYS)
    for name in ("new_minimum_recalls", "coverage_minimum_recalls"):
        goals = _optional_sequence(options.get(name), name)
        if goals is not None and len(goals) != 3:
            raise RevisionRequestInvalid(f"{name} must contain three tier goals")


def _validate_reverse(value: object) -> None:
    if value is None:
        return
    reverse = _mapping(value, "reverse")
    goal = reverse.get("goal", "workload")
    if goal not in _SEARCH_GOALS:
        raise RevisionRequestInvalid("reverse.goal is not a supported search goal")
    if goal in ("start", "frontier"):
        offsets = _sequence(reverse.get("days_before_exam"), "reverse.days_before_exam")
        for offset in offsets:
            _integer(offset, "days before the exam", 1, MAX_WINDOW_DAYS)
    for name in ("daily_caps", "days_before_exam", "new_caps"):
        grid = _optional_sequence(reverse.get(name), f"reverse.{name}")
        if grid is None:
            continue
        if not grid:
            raise RevisionRequestInvalid(f"reverse.{name} must contain at least one candidate")
        if len(grid) > MAX_SEARCH_GRID:
            raise RevisionRequestInvalid(
                f"reverse.{name} must not contain more than {MAX_SEARCH_GRID} candidates"
            )


def _validate_strategies(value: object) -> None:
    if value is None:
        return
    strategies = _sequence(value, "strategies")
    seen: set[str] = set()
    for strategy in strategies:
        if not isinstance(strategy, str) or strategy not in _STRATEGIES:
            raise RevisionRequestInvalid(f"unknown strategy: {strategy!r}")
        if strategy in seen:
            raise RevisionRequestInvalid("strategies must not repeat")
        seen.add(strategy)


def validate_payload(payload: object) -> None:
    """Pre-check the wire request before constructing the library DTOs.

    The library performs the semantic checks; this pass closes the known gaps
    (tier rules, ``deck_weights`` length, schema version) and enforces the
    page's resource bounds before a job process is spawned.
    """
    data = _mapping(payload, "revision request")
    version = data.get("schema_version")
    if version is not None and version != SUPPORTED_SCHEMA_VERSION:
        raise RevisionRequestInvalid(
            f"unsupported revision schema_version {version!r}; "
            f"expected {SUPPORTED_SCHEMA_VERSION!r}"
        )
    _validate_scenario(data.get("scenario"))
    collection = _mapping(data.get("collection"), "collection")
    _validate_tiers(collection.get("tiers"))
    weights = _optional_sequence(collection.get("deck_weights"), "collection.deck_weights")
    if weights is not None and len(weights) != 2:
        raise RevisionRequestInvalid("collection.deck_weights must contain two weights")
    _validate_options(data.get("options"))
    _validate_strategies(data.get("strategies"))
    _validate_reverse(data.get("reverse"))
    if "recall_at" not in data:
        raise RevisionRequestInvalid("missing required request field: recall_at")
    recall_at = data["recall_at"]
    if recall_at is not None:
        _instant(recall_at, "recall_at")
    _optional_integer(
        data.get("card_sample_per_tier"), "card_sample_per_tier", 0, 100
    )


def available_workers() -> tuple[tuple[int, ...], int]:
    """Worker choices for this build and its default.

    Frozen multiprocessing ``spawn`` hangs during interpreter startup on
    Windows, so the desktop build runs the single-process path only.
    """
    if getattr(sys, "frozen", False):
        return (1,), 1
    return ALLOWED_WORKERS, DEFAULT_WORKERS


def require_worker_count(workers: int) -> int:
    if workers not in ALLOWED_WORKERS:
        raise RevisionRequestInvalid(
            f"workers must be one of {', '.join(str(value) for value in ALLOWED_WORKERS)}"
        )
    return workers


def run_revision_request(
    payload: object,
    *,
    workers: int,
    progress: ProgressCallback | None = None,
) -> RevisionSimulationResult:
    """Validate, parse, and run one revision simulation."""
    validate_payload(payload)
    require_worker_count(workers)
    data = _mapping(payload, "revision request")
    try:
        scenario = _mapping(data.get("scenario"), "scenario")
        if "new_card_policy" not in scenario:
            scenario = {**scenario, "new_card_policy": {"mode": "none"}}
        request = RevisionRequest.from_dict({**data, "scenario": scenario})
    except (InvalidScenario, ValueError, TypeError, IndexError) as exc:
        raise RevisionRequestInvalid(_safe_message(exc)) from exc
    try:
        return run_revision_simulation(request, workers=workers, progress=progress)
    except (InvalidScenario, ValueError, TypeError, IndexError) as exc:
        raise RevisionRequestInvalid(_safe_message(exc)) from exc


def _safe_message(exc: Exception) -> str:
    message = str(exc).strip()
    return message[:500] or exc.__class__.__name__


__all__ = [
    "ALLOWED_WORKERS",
    "DEFAULT_WORKERS",
    "ProgressCallback",
    "RevisionRequestInvalid",
    "available_workers",
    "generic_preset",
    "require_worker_count",
    "run_revision_request",
    "validate_payload",
]
