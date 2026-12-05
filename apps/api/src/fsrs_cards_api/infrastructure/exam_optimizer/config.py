"""Normalize and validate one Revision Simulator request.

The shape follows FSRS2000's scenario JSON so the pane can port its model and
its exported settings. Profile mode adds the source, the observation instant,
and the profile's study-day boundary; the collection counts remain in the
document for display but are rebuilt from the database by the worker.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fsrs_cards_api.infrastructure.exam_optimizer.errors import (
    RevisionRequestInvalid,
)
from fsrs_cards_api.infrastructure.exam_optimizer.settings import (
    CHOICES,
    DEFAULTS,
    integer,
    validate_numbers,
)

STRATEGIES = (
    "no_reviews",
    "regular_fsrs",
    "fsrs_plus_optimized",
    "fully_optimized",
)

LEGACY_DEFAULTS: dict[str, object] = {
    "timing_search": "soo",
    "follow_up_depth": 0,
    "recall_at": "",
    "scoring_workers": 8,
    "missed_mode": "days",
    "missed_percent": 0,
}

TIER_KEYS = {
    "weight",
    "stability",
    "difficulty",
    "unseen_count",
    "size",
    "floor",
    "new_goal",
    "coverage",
    "extra",
}


def fold_pre_revision(value: dict[str, object]) -> None:
    """Move a legacy Backward-only pre-revision choice to the shared key."""
    reverse = value.get("reverse")
    if not isinstance(reverse, dict):
        return
    nested = reverse.get("pre_revision")
    if "pre_revision" not in value and nested in CHOICES["pre_revision"]:
        value["pre_revision"] = nested
    cleaned = dict(reverse)
    cleaned.pop("pre_revision", None)
    value["reverse"] = cleaned


def _mapping(value: object, label: str) -> Mapping[str, object]:
    if not isinstance(value, dict):
        raise RevisionRequestInvalid(f"{label} must be an object.")
    return cast(Mapping[str, object], value)


def _sequence(value: object, label: str) -> Sequence[object]:
    if not isinstance(value, list):
        raise RevisionRequestInvalid(f"{label} must be an array.")
    return value


def parse_steps(value: object) -> tuple[int, ...]:
    if not isinstance(value, str):
        raise RevisionRequestInvalid("Enter steps as text, such as 10m, 2h.")
    durations: list[int] = []
    for item in value.lower().replace(",", " ").split():
        match = re.fullmatch(r"(\d+)([smhd]?)", item)
        if match is None:
            raise RevisionRequestInvalid("Enter steps in seconds or use 10m and 2h.")
        multiplier = {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}[match.group(2)]
        durations.append(integer(int(match.group(1)) * multiplier, 1, 86400, "Learning step"))
    if not durations:
        raise RevisionRequestInvalid("Enter at least one learning step.")
    return tuple(durations)


def parse_dates(value: object, label: str) -> tuple[date, ...]:
    if not isinstance(value, str):
        raise RevisionRequestInvalid(f"{label} must be text.")
    try:
        return tuple(
            date.fromisoformat(item)
            for item in value.replace(",", " ").split()
        )
    except ValueError as exc:
        raise RevisionRequestInvalid(f"Use YYYY-MM-DD for {label}.") from exc


def parse_overrides(value: object) -> dict[date, int]:
    if not isinstance(value, str):
        raise RevisionRequestInvalid("Date caps must be text.")
    result: dict[date, int] = {}
    for item in value.replace(",", " ").split():
        try:
            day, limit = item.split("=", 1)
            result[date.fromisoformat(day)] = integer(int(limit), 0, None, "Daily cap")
        except ValueError as exc:
            raise RevisionRequestInvalid("Use YYYY-MM-DD=400 for date caps.") from exc
    return result


def study_day(instant: datetime, zone: str, day_start_hour: int) -> date:
    local = instant.astimezone(ZoneInfo(zone))
    if local.hour < day_start_hour:
        return (local - timedelta(days=1)).date()
    return local.date()


def _local_exam(config: Mapping[str, object], zone: str) -> datetime:
    value = config.get("exam")
    if not isinstance(value, str) or "T" not in value:
        raise RevisionRequestInvalid("Choose the exam date and time.")
    try:
        exam = datetime.fromisoformat(value)
    except ValueError as exc:
        raise RevisionRequestInvalid("Choose the exam date and time.") from exc
    if exam.tzinfo is not None:
        raise RevisionRequestInvalid("Use a local exam date and time.")
    return exam.replace(tzinfo=ZoneInfo(zone))


def _observed_instant(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def default_config() -> dict[str, Any]:
    from fsrs_cards_api.infrastructure.exam_optimizer.settings import default_scenario

    scenario = default_scenario()
    scenario.update(
        source="synthetic",
        day_start_hour=4,
        observed_at="",
    )
    return scenario


def normalize_config(
    config: object,
    *,
    source: str,
    observed_at: datetime,
) -> dict[str, Any]:
    """Return a validated, fully-populated request document."""
    if source not in ("profile", "synthetic"):
        raise RevisionRequestInvalid("Choose the profile or synthetic collection.")
    value = dict(_mapping(config, "Simulation configuration"))
    value.pop("prior_retention", None)
    # Tier C protection is derived from the mode and the tier inputs now.
    value.pop("protect_c", None)
    value["source"] = source
    value["observed_at"] = _observed_instant(observed_at).isoformat()
    value.setdefault("day_start_hour", 4)
    defaults = default_config()
    fold_pre_revision(value)
    value.setdefault("pre_revision", defaults["pre_revision"])
    for tier, old_default in (("vital", 3), ("high_yield", 1), ("testable", 1)):
        flag = f"reassess_{tier}_relearning"
        threshold = f"{tier}_relearning_after"
        if flag in value:
            enabled = value.pop(flag)
            if type(enabled) is not bool:
                raise RevisionRequestInvalid(f"{flag} must be on or off.")
            attempts = value.get(threshold, old_default)
            value[threshold] = (
                ("immediate" if attempts == 0 else attempts) if enabled else 0
            )
        else:
            value.setdefault(threshold, 0)
    for key, fallback in LEGACY_DEFAULTS.items():
        value.setdefault(key, fallback)
    if isinstance(value.get("tiers"), list):
        value["tiers"] = [
            {key: item for key, item in tier_item.items() if key not in ("age", "due")}
            if isinstance(tier_item, dict)
            else tier_item
            for tier_item in cast(list[object], value["tiers"])
        ]
        for tier_item in cast(list[object], value["tiers"]):
            if (
                isinstance(tier_item, dict)
                and "unseen" in tier_item
                and "unseen_count" not in tier_item
            ):
                total = integer(tier_item.get("size"), 0, None, "Legacy tier total")
                percent = integer(
                    tier_item.pop("unseen"), 0, 100, "Legacy unseen percentage"
                )
                tier_item["unseen_count"] = round(total * percent / 100)
                tier_item["size"] = total - tier_item["unseen_count"]
    tiers = value.get("tiers")
    if (
        not isinstance(tiers, list)
        or len(tiers) != 3
        or any(
            not isinstance(tier_check, dict) or set(tier_check) != TIER_KEYS
            for tier_check in tiers
        )
    ):
        raise RevisionRequestInvalid(
            "Tier settings are incomplete or contain unrecognized fields."
        )
    for label, tier_row in zip(
        "ABC", cast(list[dict[str, object]], tiers), strict=True
    ):
        integer(tier_row["size"], 0, None, f"Tier {label} studied count")
        integer(tier_row["unseen_count"], 0, None, f"Tier {label} unseen count")
    assigned = sum(
        cast(int, tier_row["size"]) + cast(int, tier_row["unseen_count"])
        for tier_row in cast(list[dict[str, object]], tiers)
    )
    value.setdefault("collection_size", assigned)
    size = integer(value.get("collection_size"), 1, None, "Collection size")
    if "protection_timing" not in value and "search" in value and "trigger" in value:
        search = value.pop("search")
        trigger = value.pop("trigger")
        if not search and trigger != 1:
            raise RevisionRequestInvalid(
                "This scenario used a manual start day. Choose Day 1 or Let the planner decide."
            )
        value["protection_timing"] = "planner" if search else "day_one"
    allowed = set(defaults)
    unknown = set(value) - allowed - {"reverse"}
    missing = set(defaults) - set(value)
    if unknown or missing:
        raise RevisionRequestInvalid("Invalid simulation configuration.")
    if (
        value["protection_timing"] not in CHOICES["protection_timing"]
        or value["timing_search"] not in CHOICES["timing_search"]
        or value["missed_mode"] not in CHOICES["missed_mode"]
        or value["pre_revision"] not in CHOICES["pre_revision"]
    ):
        raise RevisionRequestInvalid("Invalid simulation configuration.")
    inactive = "missed" if value["missed_mode"] == "percent" else "missed_percent"
    try:
        validate_numbers(
            "scenario",
            {
                key: item
                for key, item in value.items()
                if key != inactive
                and not (key.endswith("_relearning_after") and item == "immediate")
            },
        )
    except ValueError as exc:
        raise RevisionRequestInvalid(str(exc)) from exc
    if assigned != size:
        raise RevisionRequestInvalid(
            f"Tier A, B and C must add up to {size:,} cards (currently {assigned:,})."
        )
    for tier_row in cast(list[dict[str, object]], tiers):
        validate_numbers(
            "tiers",
            {
                key: item
                for key, item in tier_row.items()
                if not (key == "floor" and item is None)
            },
        )
    _validate_reverse(value)
    workers = value["scoring_workers"]
    if type(workers) is not int or workers not in CHOICES["scoring_workers"]:
        raise RevisionRequestInvalid("Select 1, 4, or 8 scoring workers.")
    _validate_calendar(value, source)
    return value


def _validate_reverse(value: dict[str, Any]) -> None:
    if "reverse" not in value:
        return
    reverse = _mapping(value["reverse"], "Backward settings")
    goal = reverse.get("goal")
    if goal not in CHOICES["goal"]:
        raise RevisionRequestInvalid("Choose a backward planning goal.")
    reverse = dict(reverse)
    reverse.pop("pre_revision", None)
    if goal in ("workload", "catch_up"):
        method = reverse.get(
            "workload_search", "manual" if "daily_caps" in reverse else "automatic"
        )
        if method not in CHOICES["workload_search"]:
            raise RevisionRequestInvalid("Choose a daily cap search method.")
        reverse["workload_search"] = method
        if method == "full_scan":
            low = integer(reverse.get("workload_min", 0), 0, None, "First daily cap")
            high = integer(reverse.get("workload_max", 200), low, None, "Last daily cap")
            reverse.update(workload_min=low, workload_max=high)
    if goal == "start":
        method = reverse.get(
            "start_search", "manual" if "days_before_exam" in reverse else "automatic"
        )
        if method not in CHOICES["start_search"]:
            raise RevisionRequestInvalid("Choose a revision start search method.")
        reverse["start_search"] = method
        if method != "manual":
            low = integer(reverse.get("start_min", 1), 1, 365, "Latest start offset")
            high = integer(
                reverse.get("start_max", max(cast(int, value["days"]), low)),
                low,
                365,
                "Earliest start offset",
            )
            reverse.update(start_min=low, start_max=high)
    if goal == "intake":
        method = reverse.get(
            "intake_search", "manual" if "new_caps" in reverse else "automatic"
        )
        if method not in CHOICES["intake_search"]:
            raise RevisionRequestInvalid("Choose a new-card intake search method.")
        reverse["intake_search"] = method
        if method == "full_scan":
            low = integer(reverse.get("intake_min", 0), 0, None, "First daily new-card limit")
            high = integer(reverse.get("intake_max", 50), low, None, "Last daily new-card limit")
            reverse.update(intake_min=low, intake_max=high)
    if goal == "frontier":
        mode = reverse.get(
            "frontier_mode", "manual" if "daily_caps" in reverse else "fixed_start"
        )
        if mode not in CHOICES["frontier_mode"]:
            raise RevisionRequestInvalid("Choose a start-date and workload tradeoff mode.")
        reverse["frontier_mode"] = mode
        if mode == "fixed_start":
            try:
                day = date.fromisoformat(cast(str, reverse.get("frontier_date", "")))
            except (TypeError, ValueError) as exc:
                raise RevisionRequestInvalid("Choose a revision start date.") from exc
            exam_day = _local_exam(value, cast(str, value["zone"])).date()
            integer((exam_day - day).days, 1, 365, "Days before exam")
            reverse["frontier_date"] = day.isoformat()
        elif mode == "fixed_cap":
            cap = integer(reverse.get("frontier_cap"), 0, None, "Daily revision cap")
            high = integer(
                reverse.get("start_max", value["days"]), 1, 365, "Earliest start offset"
            )
            reverse.update(frontier_cap=cap, start_max=high)
    value["reverse"] = reverse


def _validate_calendar(value: dict[str, Any], source: str) -> None:
    zone = value.get("zone")
    if not isinstance(zone, str):
        raise RevisionRequestInvalid("Choose a time zone.")
    try:
        ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise RevisionRequestInvalid("Choose a valid time zone.") from exc
    day_start_hour = integer(value.get("day_start_hour"), 0, 23, "Study-day boundary hour")
    exam = _local_exam(value, zone)
    if exam.time() < time(day_start_hour):
        raise RevisionRequestInvalid(
            f"Choose an exam time at or after the {day_start_hour:02d}:00 study-day boundary."
        )
    days = integer(value.get("days"), 1, 365, "Revision days")
    start_day = exam.date() - timedelta(days=days)
    if source != "profile":
        return
    observed = datetime.fromisoformat(cast(str, value["observed_at"]))
    observed_day = study_day(observed, zone, day_start_hour)
    if start_day < observed_day:
        raise RevisionRequestInvalid(
            "The exam is too close for the requested revision days. Shorten the window."
        )
    reverse = value.get("reverse")
    if not isinstance(reverse, dict):
        return
    goal = reverse.get("goal")
    exam_day = exam.date()
    if goal in ("start", "frontier"):
        for offset in _start_offsets(reverse, days, exam_day):
            candidate = exam_day - timedelta(days=offset)
            if candidate < observed_day:
                raise RevisionRequestInvalid(
                    "Profile backward planning can only test starts from today onward."
                )
    if goal == "catch_up":
        try:
            as_of = date.fromisoformat(cast(str, reverse.get("as_of", "")))
        except (TypeError, ValueError) as exc:
            raise RevisionRequestInvalid("Choose the catch-up date.") from exc
        if as_of < observed_day or as_of >= exam_day:
            raise RevisionRequestInvalid(
                "Profile catch-up uses a date from today up to the exam."
            )
        missed = reverse.get("missed_dates", [])
        if not isinstance(missed, list) or any(
            not isinstance(item, str) for item in missed
        ):
            raise RevisionRequestInvalid("Enter missed study dates as YYYY-MM-DD.")
        for item in missed:
            day = date.fromisoformat(item)
            if day < observed_day or day >= as_of:
                raise RevisionRequestInvalid(
                    "Planned missed dates must be today or later and before the catch-up date."
                )


def _start_offsets(
    reverse: Mapping[str, object], days: int, exam_day: date
) -> list[int]:
    goal = reverse.get("goal")
    if goal == "start" and reverse.get("start_search") in ("automatic", "full_scan"):
        low = int(cast(int, reverse.get("start_min", 1)))
        high = int(cast(int, reverse.get("start_max", days)))
        return list(range(low, high + 1))
    if goal == "frontier" and reverse.get("frontier_mode") == "fixed_start":
        frontier = date.fromisoformat(cast(str, reverse["frontier_date"]))
        return [(exam_day - frontier).days]
    if goal == "frontier" and reverse.get("frontier_mode") == "fixed_cap":
        return list(range(1, int(cast(int, reverse.get("start_max", days))) + 1))
    values = reverse.get("days_before_exam", [])
    if not isinstance(values, list):
        return []
    return [int(cast(int, item)) for item in values]


__all__ = [
    "DEFAULTS",
    "STRATEGIES",
    "TIER_KEYS",
    "default_config",
    "normalize_config",
    "parse_dates",
    "parse_overrides",
    "parse_steps",
    "study_day",
]
