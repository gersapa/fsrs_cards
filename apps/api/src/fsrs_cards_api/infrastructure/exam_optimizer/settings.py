"""Defaults, bounds, and validation for the Revision Simulator request.

The document at ``revision_simulator.json`` copies FSRS2000's
``simulator_settings.json`` and adds the extra scenario assumptions that used
to live in the simulator's Python ``DEFAULT`` mapping. A later slice can add a
settings UI on top of the same document; for now the backend serves it to the
pane and validates every request against it.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from datetime import date, datetime
from pathlib import Path
from typing import Any, cast

from revision_planner import MAX_FOLLOW_UP_DEPTH

SETTINGS_PATH = Path(__file__).with_name("revision_simulator.json")

OPTIONAL_MAXIMUM = {
    "cap",
    "total",
    "new_cap",
    "regular_new",
    "daily_caps",
    "new_caps",
    "workload_min",
    "workload_max",
    "intake_min",
    "intake_max",
    "vital_relearning_after",
    "high_yield_relearning_after",
    "testable_relearning_after",
}

CHOICES: dict[str, tuple[object, ...]] = {
    "mode": ("protect_a", "protect_ab", "protect_ab_maximize_c"),
    "admit": ("none", "capped", "optimizer_decides"),
    "protection_timing": ("day_one", "planner"),
    "timing_search": ("soo", "full_scan"),
    "pattern": ("both", "scattered", "final"),
    "missed_mode": ("days", "percent"),
    "scoring_workers": (1, 4, 8),
    "strategies": (
        "no_reviews",
        "regular_fsrs",
        "fsrs_plus_optimized",
        "fully_optimized",
    ),
    "goal": ("workload", "start", "catch_up", "intake", "frontier"),
    "workload_search": ("automatic", "manual", "full_scan"),
    "start_search": ("automatic", "manual", "full_scan"),
    "frontier_mode": ("fixed_start", "fixed_cap", "manual"),
    "intake_search": ("automatic", "manual", "full_scan"),
    "pre_revision": ("no_study", "regular_fsrs"),
    "model": ("profile", "good"),
    "source": ("profile", "synthetic"),
}

_INTEGER_MAX = 2**53 - 1
_TEXT_KEYS = {"exam", "recall_at", "dates", "overrides", "as_of"}
_BOOL_KEYS = {
    "sunday",
    "reassess_vital_relearning",
    "reassess_high_yield_relearning",
    "extra",
}
_LIST_KEYS = {"strategies", "daily_caps", "days_before_exam", "new_caps", "missed_dates"}


class SettingsError(ValueError):
    """The bundled simulator settings document is malformed."""


def integer(value: object, low: int, high: int | None, name: str) -> int:
    if (
        type(value) is not int
        or value > _INTEGER_MAX
        or value < low
        or (high is not None and value > high)
    ):
        bounds = f"from {low} to {high}" if high is not None else f"of at least {low}"
        raise ValueError(f"{name} must be a whole number {bounds}.")
    return value


def _mapping(value: object, name: str) -> Mapping[str, object]:
    if not isinstance(value, dict):
        raise SettingsError(f"{name} must be an object.")
    return cast(Mapping[str, object], value)


def _sequence(value: object, name: str) -> Sequence[object]:
    if not isinstance(value, list):
        raise SettingsError(f"{name} must be an array.")
    return value


def _load() -> dict[str, Any]:
    try:
        document = json.loads(SETTINGS_PATH.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise SettingsError(f"Check {SETTINGS_PATH.name}. {exc}") from exc
    root = _mapping(document, "settings document")
    if root.get("schema_version") != 1:
        raise SettingsError("settings schema_version must be 1.")
    settings = _mapping(root.get("settings"), "settings")
    defaults = _mapping(root.get("default"), "default")
    _validate_settings(settings)
    _validate_defaults(defaults)
    return {
        "schema_version": 1,
        "provenance": str(root.get("provenance", "")),
        "settings": dict(settings),
        "default": dict(defaults),
    }


def _validate_settings(settings: Mapping[str, object]) -> None:
    integer(
        settings.get("default_unseen_percent"),
        0,
        100,
        "Default unseen percentage",
    )
    for group in ("scenario", "tiers", "backward"):
        specs = _mapping(settings.get(group), group)
        for key, raw in specs.items():
            spec = _mapping(raw, f"{group}.{key}")
            default = spec["default"]
            values = default if isinstance(default, list) else [default]
            if group == "tiers" and (
                not isinstance(default, list) or len(default) != 3
            ):
                raise SettingsError(f"{key} needs three defaults in Tier A, B, C order.")
            if key in _LIST_KEYS and not isinstance(default, list):
                raise SettingsError(f"The default for {key} must be a list.")
            if key in _BOOL_KEYS and any(type(value) is not bool for value in values):
                raise SettingsError(f"The default for {key} must use true or false.")
            if key in _TEXT_KEYS and not isinstance(default, str):
                raise SettingsError(f"The default for {key} must be text.")
            if key == "exam" or (key == "recall_at" and default):
                if not isinstance(default, str) or "T" not in default:
                    raise SettingsError(f"Use a local date and time for {key}.")
                if datetime.fromisoformat(default).tzinfo is not None:
                    raise SettingsError(f"Use a local date and time for {key}.")
            if key == "missed_dates":
                for value in values:
                    if not isinstance(value, str):
                        raise SettingsError("missed_dates entries must be text.")
                    date.fromisoformat(value)
            if key == "as_of" and default:
                if not isinstance(default, str):
                    raise SettingsError("as_of must be text.")
                date.fromisoformat(default)
            if "min" in spec or "max" in spec or key in OPTIONAL_MAXIMUM:
                low = spec.get("min")
                high = spec.get("max") if key in OPTIONAL_MAXIMUM else spec.get("max")
                if type(low) is not int or not 0 <= low <= _INTEGER_MAX:
                    raise SettingsError(f"{key} needs ordered, nonnegative bounds.")
                if high is not None and (
                    type(high) is not int or not low <= high <= _INTEGER_MAX
                ):
                    raise SettingsError(f"{key} needs ordered, nonnegative bounds.")
                if high is None and key not in OPTIONAL_MAXIMUM:
                    raise SettingsError(f"{key} needs a maximum.")
                if not values:
                    raise SettingsError(f"{key} needs at least one default candidate.")
                for index, value in enumerate(values):
                    if key == "floor" and index == 2 and value is None:
                        continue
                    integer(value, low, high, f"Default for {key}")
            if key in CHOICES and (
                not values
                or any(
                    not any(type(value) is type(option) and value == option for option in CHOICES[key])
                    for value in values
                )
            ):
                raise SettingsError(f"Choose a default for {key} from {CHOICES[key]}.")
            if key in CHOICES and key != "strategies" and isinstance(default, list):
                raise SettingsError(f"Choose one default for {key}.")
    for key, minimum, maximum in (
        ("collection_size", 1, _INTEGER_MAX),
        ("missed_percent", 0, 100),
        ("reserve", 0, 100),
        ("required_success", 1, 100),
        ("days", 1, _INTEGER_MAX),
        ("duration", 1, _INTEGER_MAX),
        ("rollouts", 1, _INTEGER_MAX),
        ("seed", 0, 2**32 - 1),
        ("follow_up_depth", 0, MAX_FOLLOW_UP_DEPTH),
    ):
        scenario = _mapping(settings["scenario"], "scenario")
        spec = _mapping(scenario[key], f"scenario.{key}")
        low = spec.get("min")
        high = spec.get("max")
        if (
            type(low) is not int
            or type(high) is not int
            or not minimum <= low <= high <= maximum
        ):
            raise SettingsError(f"{key} bounds must stay within {minimum} through {maximum}.")
    tiers = _mapping(settings["tiers"], "tiers")
    floor = _mapping(tiers["floor"], "tiers.floor")
    if type(floor.get("max")) is not int or cast(int, floor["max"]) > 100:
        raise SettingsError("Recall target bounds must stay within 0 through 100.")


def _validate_defaults(defaults: Mapping[str, object]) -> None:
    zone = defaults.get("zone")
    if not isinstance(zone, str) or not zone:
        raise SettingsError("default.zone must be a time zone name.")
    integer(defaults.get("retention"), 0, 100, "default.retention")
    if defaults.get("model") not in CHOICES["model"]:
        raise SettingsError("default.model must be profile or good.")
    for key in ("learning", "relearning"):
        if not isinstance(defaults.get(key), str):
            raise SettingsError(f"default.{key} must be text.")
    for key in ("branch_one", "branch_two"):
        integer(defaults.get(key), 0, 100, f"default.{key}")
    tiers = _sequence(defaults.get("tiers"), "default.tiers")
    if len(tiers) != 3:
        raise SettingsError("default.tiers needs three entries.")
    for index, raw in enumerate(tiers):
        tier = _mapping(raw, f"default.tiers[{index}]")
        if set(tier) != {"weight", "stability", "difficulty"}:
            raise SettingsError(
                "default tier entries need weight, stability, and difficulty."
            )
        weight = tier["weight"]
        stability = tier["stability"]
        difficulty = tier["difficulty"]
        if type(weight) not in (int, float) or cast(float, weight) < 0.000001:
            raise SettingsError("default tier weight must be positive.")
        if type(stability) not in (int, float) or cast(float, stability) < 0:
            raise SettingsError("default tier stability must be non-negative.")
        if type(difficulty) not in (int, float) or not 1 <= cast(float, difficulty) <= 10:
            raise SettingsError("default tier difficulty must be between 1 and 10.")


DOCUMENT = _load()
SETTINGS: dict[str, Any] = cast(dict[str, Any], DOCUMENT["settings"])
DEFAULTS: dict[str, Any] = cast(dict[str, Any], DOCUMENT["default"])


def defaults(group: str) -> dict[str, Any]:
    specs = cast(Mapping[str, Mapping[str, Any]], SETTINGS[group])
    return {key: spec["default"] for key, spec in specs.items()}


def validate_numbers(group: str, values: Mapping[str, object]) -> None:
    specs = cast(Mapping[str, Mapping[str, Any]], SETTINGS[group])
    for key, spec in specs.items():
        if "min" in spec and key in values and not (key == "cap" and values[key] is None):
            integer(values[key], int(spec["min"]), spec.get("max"), key.replace("_", " "))


def tier_split(collection_size: int, unseen_percent: int) -> list[tuple[int, int, int]]:
    """The shipped 1:3:4 split with largest-remainder rounding.

    Returns ``(total, unseen, studied)`` for tiers A, B, C.
    """
    counts, remainders = zip(
        *(divmod(collection_size * weight, 8) for weight in (1, 3, 4)),
        strict=True,
    )
    order = sorted(range(3), key=remainders.__getitem__, reverse=True)
    extras = set(order[: collection_size - sum(counts)])
    result: list[tuple[int, int, int]] = []
    for index, count in enumerate(counts):
        total = count + (index in extras)
        unseen = round(total * unseen_percent / 100)
        result.append((total, unseen, total - unseen))
    return result


def default_tiers() -> list[dict[str, Any]]:
    """The concrete FSRS2000 default tier settings for the pane."""
    scenario = cast(Mapping[str, Mapping[str, Any]], SETTINGS["scenario"])
    tier_specs = cast(Mapping[str, Mapping[str, Any]], SETTINGS["tiers"])
    assumptions = cast(list[Mapping[str, Any]], DEFAULTS["tiers"])
    split = tier_split(
        int(scenario["collection_size"]["default"]),
        int(SETTINGS["default_unseen_percent"]),
    )
    return [
        {
            **assumptions[index],
            "unseen_count": unseen,
            "size": studied,
            "floor": tier_specs["floor"]["default"][index],
            "new_goal": tier_specs["new_goal"]["default"][index],
            "coverage": tier_specs["coverage"]["default"][index],
            "extra": tier_specs["extra"]["default"][index],
        }
        for index, (total, unseen, studied) in enumerate(split)
    ]


def default_scenario() -> dict[str, Any]:
    """FSRS2000's complete synthetic default scenario."""
    return {
        **defaults("scenario"),
        **DEFAULTS,
        "tiers": default_tiers(),
    }


def settings_document() -> dict[str, Any]:
    """The JSON document served to the pane, plus the concrete defaults."""
    return {
        "schema_version": DOCUMENT["schema_version"],
        "provenance": DOCUMENT["provenance"],
        "settings": SETTINGS,
        "default": DEFAULTS,
        "default_scenario": default_scenario(),
        "choices": {key: list(values) for key, values in CHOICES.items()},
    }


__all__ = [
    "CHOICES",
    "DEFAULTS",
    "DOCUMENT",
    "SETTINGS",
    "SETTINGS_PATH",
    "SettingsError",
    "default_scenario",
    "default_tiers",
    "defaults",
    "integer",
    "settings_document",
    "tier_split",
    "validate_numbers",
]
