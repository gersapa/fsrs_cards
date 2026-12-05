"""Map one normalized request to the planner's scenario and options."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any, cast
from uuid import UUID
from zoneinfo import ZoneInfo

from revision_planner import (
    FULLY_OPTIMIZED,
    ExamScenario,
    MemorySnapshot,
    NewCardPolicy,
    Options,
    PresetConfig,
)

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    STRATEGIES,
    parse_dates,
    parse_overrides,
)


@dataclass(frozen=True)
class ScenarioBundle:
    scenario: ExamScenario
    options: Options
    exam: datetime
    start: datetime
    recall_at: datetime
    scheduled: tuple[date, ...]
    blackouts: frozenset[date]
    overrides: Mapping[date, int]
    intake: NewCardPolicy
    allowed_new: tuple[int, ...]
    initial: tuple[dict[str, int], ...]
    usable_days: int
    branch_weights: tuple[int, int]


def _reverse_offsets(config: Mapping[str, object], exam_day: date) -> tuple[int, ...]:
    reverse = config.get("reverse")
    if not isinstance(reverse, Mapping):
        return ()
    goal = reverse.get("goal")
    if goal == "start" and reverse.get("start_search") in ("automatic", "full_scan"):
        return tuple(
            range(
                int(cast(int, reverse.get("start_min", 1))),
                int(cast(int, reverse.get("start_max", config["days"]))) + 1,
            )
        )
    if goal == "frontier" and reverse.get("frontier_mode") == "fixed_start":
        frontier = date.fromisoformat(cast(str, reverse["frontier_date"]))
        return ((exam_day - frontier).days,)
    if goal == "frontier" and reverse.get("frontier_mode") == "fixed_cap":
        return tuple(
            range(
                1, int(cast(int, reverse.get("start_max", config["days"]))) + 1
            )
        )
    values = reverse.get("days_before_exam", [])
    if isinstance(values, list):
        return tuple(int(cast(int, value)) for value in values)
    return ()


def _branch_weights(config: Mapping[str, object]) -> tuple[int, int]:
    weights = tuple(
        int(cast(int, config[key])) for key in ("branch_one", "branch_two")
    )
    if not sum(weights):
        raise ValueError("Set at least one mock deck weight above zero.")
    return cast(tuple[int, int], weights)


def _deck_factors(
    config: Mapping[str, object],
    profile_deck_factors: Sequence[tuple[str, float]],
    branch_weights: tuple[int, int],
) -> tuple[tuple[str, float], ...]:
    if config.get("source") == "profile":
        return tuple(profile_deck_factors)
    total = sum(branch_weights)
    return tuple(
        (str(UUID(int=200 + index)), weight * 2 / total)
        for index, weight in enumerate(branch_weights)
    )


def build_scenario(
    config: Mapping[str, object],
    snapshot: MemorySnapshot,
    profile_deck_factors: Sequence[tuple[str, float]] = (),
) -> ScenarioBundle:
    zone_name = cast(str, config["zone"])
    zone = ZoneInfo(zone_name)
    exam = datetime.fromisoformat(cast(str, config["exam"])).replace(tzinfo=zone)
    day_start_hour = int(cast(int, config["day_start_hour"]))
    reverse = config.get("reverse")
    reverse_goal = reverse.get("goal") if isinstance(reverse, Mapping) else None
    offsets = _reverse_offsets(config, exam.date())
    days = max(int(cast(int, config["days"])), max(offsets, default=0))
    before = exam.date() - timedelta(days=days)
    start = datetime.combine(before, time(day_start_hour), zone)
    recall_at = (
        datetime.fromisoformat(cast(str, config["recall_at"])).replace(tzinfo=zone)
        if config["recall_at"]
        else exam
    )
    if reverse is None and recall_at < start:
        raise ValueError("The no-study projection date must be on or after revision start.")
    scheduled = tuple(before + timedelta(days=index) for index in range(days))
    blackout_count = int(cast(int, config["blackout"]))
    blackouts = set(scheduled[-blackout_count:] if blackout_count else ())
    if config["sunday"]:
        blackouts.update(day for day in scheduled if day.weekday() == 6)
    blackouts.update(parse_dates(config["dates"], "extra blackout dates"))
    if not blackouts <= set(scheduled):
        raise ValueError("Extra blackout dates must fall within the revision dates.")
    if exam.time() < time(day_start_hour):
        raise ValueError(
            f"Choose an exam time at or after the {day_start_hour:02d}:00 study-day boundary."
        )
    tiers = cast(list[dict[str, Any]], config["tiers"])
    strategies = tuple(cast(list[str], config["strategies"]))
    if reverse is None and (
        not strategies
        or not set(strategies) <= set(STRATEGIES)
        or len(set(strategies)) != len(strategies)
    ):
        raise ValueError("Select one or more distinct strategies.")
    initial = tuple(
        {
            "existing": int(tier["size"]),
            "unseen": int(tier["unseen_count"]),
        }
        for tier in tiers
    )
    cap = cast(int | None, config["cap"])
    total = cast(int, config["total"]) or None
    minutes = cast(int, config["minutes"])
    admit = config["admit"]
    if admit not in ("none", "capped", "optimizer_decides"):
        raise ValueError("Choose a valid new-card intake mode.")
    new_cap = cast(int, config["new_cap"])
    intake = NewCardPolicy(admit, new_cap if admit == "capped" else 0)
    overrides = parse_overrides(config["overrides"])
    legal = set(scheduled) - blackouts
    if not set(overrides) <= legal:
        raise ValueError("Per-date attempt caps require eligible study dates.")
    scenario = ExamScenario(
        scenario_id=f"revision-simulator-{snapshot.subject_id}",
        exam_at=exam,
        plan_start_at=start,
        time_zone=zone_name,
        day_start_hour=day_start_hour,
        blackout_dates=tuple(sorted(blackouts)),
        daily_attempt_cap=None if overrides else cap,
        daily_attempt_caps=(
            {day: overrides.get(day, cap) for day in sorted(legal)}
            if overrides
            else None
        ),
        total_attempt_cap=total,
        daily_time_cap_seconds=minutes * 60 or None,
        new_card_policy=intake,
    )
    usable = len(legal)
    missed_days = (
        (int(cast(int, config["missed_percent"])) * usable + 50) // 100
        if config["missed_mode"] == "percent"
        else int(cast(int, config["missed"]))
    )
    if missed_days < 0 or missed_days > usable:
        raise ValueError("Extra missed days must fit inside the eligible study days.")
    allowed_new = tuple(
        index for index, tier in enumerate(tiers, 1) if tier["extra"]
    )
    discretionary = {
        "protect_a": (2, 3),
        "protect_ab": (),
        "protect_ab_maximize_c": (3,),
    }
    extra = (
        ()
        if config["mode"] == "protect_ab"
        else tuple(
            index
            for index in allowed_new
            if index not in discretionary[cast(str, config["mode"])]
        )
    )
    branch_weights = _branch_weights(config)
    fully_optimized_active = reverse is not None or FULLY_OPTIMIZED in strategies
    mode = cast(str, config["mode"])
    c_floor = (
        None if tiers[2]["floor"] is None else float(tiers[2]["floor"]) / 100
    )
    # Least work ignores Tier C completely, including the Backward threshold.
    effective_c_floor = None if mode == "protect_ab" else c_floor
    # Protect C in the C-aware modes when it has a target and cards in study.
    protect_c = (
        mode in ("protect_a", "protect_ab_maximize_c")
        and c_floor is not None
        and int(tiers[2]["size"]) > 0
    )
    options = Options(
        mode,
        None if tiers[0]["floor"] is None else float(tiers[0]["floor"]) / 100,
        None if tiers[1]["floor"] is None else float(tiers[1]["floor"]) / 100,
        weights=(
            float(tiers[0]["weight"]),
            float(tiers[1]["weight"]),
            float(tiers[2]["weight"]),
        ),
        c_floor=effective_c_floor,
        # The library turns this into a floor only when the target and cards exist.
        protect_c=protect_c,
        # The intake search no longer forces new starts, so opt in explicitly.
        maximize_new_starts=reverse_goal == "intake",
        missed_days=missed_days,
        pattern=cast(str, config["pattern"]),
        attempt_seconds=int(cast(int, config["duration"])),
        seed=int(cast(int, config["seed"])),
        search_rollouts=1,
        validation_rollouts=int(cast(int, config["rollouts"])),
        timing_search=cast(str, config["timing_search"]),
        follow_up_depth=int(cast(int, config["follow_up_depth"])),
        minimum_joint_success=int(cast(int, config["required_success"])) / 100,
        regular_new_per_day=int(cast(int, config["regular_new"])),
        additional_new_tiers=extra,
        allowed_new_tiers=allowed_new,
        new_minimum_recalls=(
            float(tiers[0]["new_goal"]),
            float(tiers[1]["new_goal"]),
            float(tiers[2]["new_goal"]),
        ),
        coverage_minimum_recalls=(
            float(tiers[0]["coverage"]),
            float(tiers[1]["coverage"]),
            float(tiers[2]["coverage"]),
        ),
        fixed_protection_quota=(
            int(cast(int, config["reserve"])) / 100
            if reverse is not None and config["protection_timing"] == "day_one"
            else None
        ),
        deck_factors=_deck_factors(config, profile_deck_factors, branch_weights),
        reassess_vital_relearning=(
            fully_optimized_active and config["vital_relearning_after"] != 0
        ),
        vital_relearning_after=(
            0
            if config["vital_relearning_after"] == "immediate"
            else int(cast(int, config["vital_relearning_after"]))
        ),
        reassess_high_yield_relearning=(
            fully_optimized_active and config["high_yield_relearning_after"] != 0
        ),
        high_yield_relearning_after=(
            0
            if config["high_yield_relearning_after"] == "immediate"
            else int(cast(int, config["high_yield_relearning_after"]))
        ),
        # The library gates Tier C by protection mode, so pass the flag through.
        reassess_testable_relearning=(
            fully_optimized_active and config["testable_relearning_after"] != 0
        ),
        testable_relearning_after=(
            0
            if config["testable_relearning_after"] == "immediate"
            else int(cast(int, config["testable_relearning_after"]))
        ),
    )
    return ScenarioBundle(
        scenario=scenario,
        options=options,
        exam=exam,
        start=start,
        recall_at=recall_at,
        scheduled=scheduled,
        blackouts=frozenset(blackouts),
        overrides=overrides,
        intake=intake,
        allowed_new=allowed_new,
        initial=initial,
        usable_days=usable,
        branch_weights=branch_weights,
    )


def default_preset_for(
    presets: Mapping[str, PresetConfig], preferred: str | None = None
) -> PresetConfig:
    if preferred is not None and preferred in presets:
        return presets[preferred]
    return next(iter(presets.values()))


__all__ = ["ScenarioBundle", "build_scenario", "default_preset_for"]
