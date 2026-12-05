"""Run forward and backward Revision Simulator requests.

Ported from FSRS2000's ``simulator/revision_simulation.py``. Everything here is
read-only: the planner computes forecasts and searches; the app never commits
a review, changes a due date, or writes a preset.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from contextlib import ExitStack
from dataclasses import asdict, replace
from datetime import date, datetime, timedelta
from time import perf_counter
from typing import Any, cast
from uuid import UUID

from revision_planner import (
    FSRS_PLUS_OPTIMIZED,
    FULLY_OPTIMIZED,
    REGULAR_FSRS,
    AdaptiveScheduler,
    MemorySnapshot,
    Options,
    Policy,
    Progress,
    RevisionPlanner,
    find_daily_workload,
    find_revision_start,
    max_new_intake,
    start_workload_frontier,
)
from revision_planner.objective import terminal_recall
from revision_planner.parallel_scoring import ParallelScoring, ScoreCache
from revision_planner.search import (
    AUTOMATIC_INTAKE_CHECKS,
    AUTOMATIC_START_CHECKS,
    AUTOMATIC_WORKLOAD_CHECKS,
    automatic_daily_workload,
    new_intake_ceiling,
    planner_at_revision_start,
    scan_daily_workload,
    workload_ceiling,
)

from fsrs_cards_api.infrastructure.exam_optimizer.cache import SimulationCache
from fsrs_cards_api.infrastructure.exam_optimizer.card_comparison import (
    COMPARED_STRATEGIES,
    CardComparison,
    StrategyTrace,
)
from fsrs_cards_api.infrastructure.exam_optimizer.config import normalize_config
from fsrs_cards_api.infrastructure.exam_optimizer.errors import (
    RevisionResultTooLarge,
    json_safe,
)
from fsrs_cards_api.infrastructure.exam_optimizer.limits import MAX_RESULT_BYTES
from fsrs_cards_api.infrastructure.exam_optimizer.preset import synthetic_preset
from fsrs_cards_api.infrastructure.exam_optimizer.profile import ProfileSnapshot
from fsrs_cards_api.infrastructure.exam_optimizer.scenario import (
    ScenarioBundle,
    build_scenario,
    default_preset_for,
)
from fsrs_cards_api.infrastructure.exam_optimizer.synthetic import (
    GoodGrades,
    fixture,
    synthetic_snapshot,
)

Report = Callable[[str], None]
ProgressUpdate = Callable[[dict[str, object]], None]

STRATEGIES = (
    "no_reviews",
    "regular_fsrs",
    "fsrs_plus_optimized",
    "fully_optimized",
)

_protection_cache: SimulationCache[tuple[Any, StrategyTrace | None]] = SimulationCache(8)
_strategy_cache: SimulationCache[tuple[Any, StrategyTrace | None]] = SimulationCache(12)
_candidate_cache: SimulationCache[Any] = SimulationCache(64)
_history_cache: SimulationCache[Any] = SimulationCache(2)
_projection_cache: SimulationCache[Any] = SimulationCache(16)
_score_cache: SimulationCache[ScoreCache] = SimulationCache(1)
_serial_recall_cache: SimulationCache[Any] = SimulationCache(1)


def _noop_report(_message: str) -> None:
    return None


def _without_relearning(options: Options) -> Options:
    """A reference planner that never defers relearning cards for a swap."""
    return replace(
        options,
        reassess_vital_relearning=False,
        reassess_high_yield_relearning=False,
        reassess_testable_relearning=False,
    )


def _pre_revision_settings(config: Mapping[str, Any]) -> tuple[str, int | None]:
    """Return the shared before-revision strategy and its daily attempt cap."""
    strategy = cast(str, config["pre_revision"])
    cap = cast(int | None, config["cap"])
    return strategy, (cap if strategy == "regular_fsrs" else None)


def _pre_revision_assumption(
    config: Mapping[str, Any],
    *,
    status: str,
    effective: str | None = None,
    applied: bool = False,
    observed_at: datetime | None = None,
    start: datetime | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """Describe the selected before-revision assumption and what it did."""
    requested, _ = _pre_revision_settings(config)
    effective_strategy = effective or ("regular_fsrs" if applied else "no_study")
    cap = cast(int | None, config["cap"])
    regular = effective_strategy == "regular_fsrs"
    return {
        "requested": requested,
        "effective": effective_strategy,
        "status": status,
        "applied": applied,
        "from": observed_at.isoformat() if observed_at is not None else None,
        "to": start.isoformat() if start is not None else None,
        "daily_attempt_cap": cap if regular else None,
        "new_cards_per_day": (
            int(cast(int, config["regular_new"])) if regular else None
        ),
        "note": note,
    }


def _planner_cache_key(planner: RevisionPlanner, collection_key: Any) -> Any:
    return (
        collection_key,
        json.dumps(planner.scenario.to_dict(), sort_keys=True),
        planner.options,
        planner.progress,
    )


def _use_serial_recall_cache(planner: RevisionPlanner, key: Any) -> None:
    scheduler = planner.scheduler
    recall = _serial_recall_cache.get(
        key,
        lambda: AdaptiveScheduler(
            replace(planner.snapshot, cards=()),
            planner.scenario,
            scheduler.memory,
            scheduler.grades,
            {},
            planner.options.attempt_seconds,
        ).recall,
    )
    scheduler.recall = recall


def _preset_for(
    snapshot: MemorySnapshot, fallback: Any, card: Any
) -> Any:
    return snapshot.presets.get(card.preset_id, fallback)


def _synthetic_setup(
    config: Mapping[str, Any],
    report: Report,
    progress: ProgressUpdate | None,
) -> tuple[MemorySnapshot, ScenarioBundle, Any]:
    template, _ = fixture()
    bundle = build_scenario(config, template)
    preset = synthetic_preset(config)
    snapshot = synthetic_snapshot(
        template,
        bundle.start,
        cast(str, config["zone"]),
        int(config["seed"]),
        preset,
        cast(list[dict[str, object]], config["tiers"]),
        report,
        None
        if progress is None
        else lambda phase, completed, total, done, work_total: progress(
            {
                "phase": phase,
                "completed": completed,
                "total": total,
                "current_done": done,
                "current_total": work_total,
                "unit": "cards",
            }
        ),
    )
    return snapshot, bundle, preset


def _profile_config(config: dict[str, Any], profile: ProfileSnapshot) -> dict[str, Any]:
    counts = cast(list[dict[str, int]], profile.summary["tier_counts"])
    tiers = cast(list[dict[str, Any]], config["tiers"])
    for index, tier in enumerate(tiers):
        tier["size"] = counts[index]["existing"]
        tier["unseen_count"] = counts[index]["unseen"]
        tier["stability"] = profile.summary["stability_means"][index] or 0.0
        tier["difficulty"] = profile.summary["difficulty_means"][index] or 5.0
    config["collection_size"] = sum(
        counts[index]["existing"] + counts[index]["unseen"] for index in range(3)
    )
    return config


def run_request(
    request: object,
    *,
    source: str,
    observed_at: datetime,
    user_id: UUID,
    profile: ProfileSnapshot | None = None,
    workers: int = 8,
    report: Report | None = None,
    progress: ProgressUpdate | None = None,
) -> dict[str, Any]:
    """Run one simulation and return the FSRS2000-shaped result document."""
    del user_id
    report = report or _noop_report
    requested_source = source
    notice: str | None = None
    if source == "profile" and profile is None:
        source = "synthetic"
        notice = (
            "The profile has no active cards or usable preset; "
            "the synthetic defaults were used instead."
        )
    config = normalize_config(request, source=source, observed_at=observed_at)
    if notice is not None:
        config["source"] = source
    if source == "profile":
        if profile is None:  # pragma: no cover - defensive
            raise ValueError("Profile mode needs a profile snapshot.")
        snapshot = profile.snapshot
        # Live profile counts decide tier eligibility before the scenario is built.
        config = _profile_config(config, profile)
        bundle = build_scenario(config, snapshot, profile.deck_factors)
        preset = default_preset_for(snapshot.presets)
    else:
        snapshot, bundle, preset = _synthetic_setup(config, report, progress)
    initial = (
        cast(list[dict[str, int]], profile.summary["tier_counts"])
        if profile is not None and source == "profile"
        else [dict(item) for item in bundle.initial]
    )
    return _run(
        config,
        source=source,
        requested_source=requested_source,
        notice=notice,
        snapshot=snapshot,
        bundle=bundle,
        preset=preset,
        initial=initial,
        workers=workers,
        report=report,
        progress=progress,
    )


def _strategy_work_weights(
    planner: RevisionPlanner,
    strategies: tuple[str, ...],
    rollouts: int,
) -> list[int] | None:
    """Nominal work per forward strategy, mirroring ``_evaluate``'s workload.

    The UI sizes the overall segments from these weights once, before the run.
    Return ``None`` when the planner cannot supply the calendar, so the UI
    falls back to equal segment widths instead of inventing a precision.
    """
    try:
        calendars = tuple(planner._calendars())
        day_count = len(planner.days)
    except (AttributeError, TypeError, ValueError):
        return None
    base = len(calendars) * rollouts
    weights: list[int] = []
    for strategy in strategies:
        weight = base
        if strategy != "no_reviews":
            weight += rollouts * sum(
                day_count - count
                for pattern, count in calendars
                if pattern != "final"
            )
        if weight <= 0:
            return None
        weights.append(int(weight))
    return weights


def _stage_plan(
    planner: RevisionPlanner,
    strategies: tuple[str, ...],
    rollouts: int,
    reverse: object | None,
) -> dict[str, object]:
    """Describe the overall segments once, before the run emits progress."""
    if reverse is not None:
        return {
            "type": "stage_plan",
            "mode": "reverse",
            "weight_source": "equal",
            "stages": [
                {
                    "id": "backward",
                    "label": "Backward search",
                    "index": 1,
                    "count": 1,
                    "weight": 1,
                }
            ],
        }
    weights = _strategy_work_weights(planner, strategies, rollouts)
    proportional = weights is not None
    stages = [
        {
            "id": f"strategy:{strategy}",
            "label": strategy.replace("_", " "),
            "index": index,
            "count": len(strategies),
            "weight": weights[index - 1] if weights is not None else 1,
        }
        for index, strategy in enumerate(strategies, 1)
    ]
    return {
        "type": "stage_plan",
        "mode": "forward",
        "weight_source": "planned-work" if proportional else "equal",
        "stages": stages,
    }


def _run(
    config: dict[str, Any],
    *,
    source: str,
    requested_source: str,
    notice: str | None,
    snapshot: MemorySnapshot,
    bundle: ScenarioBundle,
    preset: Any,
    initial: list[dict[str, int]],
    workers: int,
    report: Report,
    progress: ProgressUpdate | None,
) -> dict[str, Any]:
    def show_progress(
        phase: str,
        completed: int,
        total: int,
        current_done: int = 0,
        current_total: int = 0,
        *,
        unit: str,
        stage: dict[str, object] | None = None,
    ) -> None:
        if progress is not None:
            update: dict[str, object] = {
                "phase": phase,
                "completed": completed,
                "total": total,
                "unit": unit,
                "current_done": current_done,
                "current_total": current_total,
            }
            if stage is not None:
                update["stage"] = stage
            progress(update)

    with ExitStack() as resources:
        planner = RevisionPlanner(
            snapshot,
            bundle.scenario,
            bundle.options,
            grades=GoodGrades() if config["model"] == "good" else None,
        )
        collection_key = snapshot.fingerprint()
        grades = planner.scheduler.grades
        full_key = (
            collection_key,
            planner.scheduler.memory.engine_version,
            grades.model_id,
            grades.model_version,
            config["pre_revision"],
        )
        strategies = tuple(cast(list[str], config["strategies"]))
        reverse = config.get("reverse")
        if progress is not None:
            progress(
                _stage_plan(
                    planner,
                    strategies,
                    int(config["rollouts"]),
                    reverse,
                )
            )
        needs_adaptive_scoring = reverse is not None or any(
            strategy in (FULLY_OPTIMIZED, FSRS_PLUS_OPTIMIZED)
            for strategy in strategies
        )
        if needs_adaptive_scoring:
            scheduler = planner.scheduler
            score_key = (
                full_key,
                snapshot.subject_id,
                tuple(snapshot.presets.values()),
                planner.scenario.exam_at.isoformat(),
                planner.scenario.time_zone,
                planner.scenario.day_start_hour,
                type(grades),
                scheduler.duration,
                getattr(scheduler, "follow_up_depth", 0),
            )
            if workers == 1:
                _use_serial_recall_cache(planner, score_key)
            resources.enter_context(
                ParallelScoring(
                    scheduler,
                    workers,
                    group_unseen=True,
                    cache=_score_cache.get(score_key, ScoreCache),
                    time_independent_grades=type(grades) is GoodGrades,
                )
            )
        if reverse is not None:
            return _run_reverse(
                config,
                source=source,
                requested_source=requested_source,
                notice=notice,
                planner=planner,
                bundle=bundle,
                initial=initial,
                report=report,
                show_progress=show_progress,
                full_key=full_key,
            )
        return _run_forward(
            config,
            source=source,
            requested_source=requested_source,
            notice=notice,
            planner=planner,
            bundle=bundle,
            preset=preset,
            initial=initial,
            workers=workers,
            report=report,
            show_progress=show_progress,
            full_key=full_key,
        )


def _run_forward(
    config: dict[str, Any],
    *,
    source: str,
    requested_source: str,
    notice: str | None,
    planner: RevisionPlanner,
    bundle: ScenarioBundle,
    preset: Any,
    initial: list[dict[str, int]],
    workers: int,
    report: Report,
    show_progress: Callable[..., None],
    full_key: Any,
) -> dict[str, Any]:
    observed_at = planner.snapshot.created_at
    strategy, projection_cap = _pre_revision_settings(config)
    projected = False
    status = "not_applicable"
    if source == "synthetic":
        status = "synthetic"
    elif strategy == "no_study":
        status = "no_study"
    elif planner.scenario.plan_start_at > observed_at:
        start_day = planner.calendar.study_day(planner.scenario.plan_start_at)
        if start_day in planner.days:
            report("Projecting regular FSRS study to the revision start")
            planner = planner_at_revision_start(
                planner,
                start_day,
                pre_revision=strategy,
                pre_revision_daily_cap=projection_cap,
            )
            projected = True
            status = "projected"
    report("Projecting recall from the starting snapshot")
    snapshot = planner.snapshot
    pre_revision = (
        {
            "strategy": "regular_fsrs",
            "from": observed_at.isoformat(),
            "to": bundle.start.isoformat(),
            "daily_attempt_cap": config["cap"],
            "new_cards_per_day": config["regular_new"],
        }
        if projected
        else None
    )
    assumption = _pre_revision_assumption(
        config,
        status=status,
        effective="regular_fsrs" if projected else "no_study",
        applied=projected,
        observed_at=observed_at if status in ("projected", "no_study") else None,
        start=bundle.start if status in ("projected", "no_study") else None,
        note=(
            "Synthetic collections start at the revision window."
            if status == "synthetic"
            else None
        ),
    )

    def calculate_recall(at: datetime) -> tuple[tuple[float, ...], tuple[int, ...]]:
        totals = [0.0, 0.0, 0.0]
        sizes = [0, 0, 0]
        for card in planner.cards.values():
            if card.state.name != "NEW":
                tier = planner.scheduler.tiers[card.card_id] - 1
                totals[tier] += float(
                    terminal_recall(
                        card,
                        at,
                        _preset_for(snapshot, preset, card),
                        planner.scheduler.memory,
                    )
                )
                sizes[tier] += 1
        return tuple(totals), tuple(sizes)

    def recall_by_tier(at: datetime) -> dict[str, Any]:
        key = (
            full_key,
            config["cap"],
            planner.scenario.scope,
            planner.scenario.time_zone,
            planner.scenario.day_start_hour,
            at.isoformat(),
        )
        totals, sizes = _projection_cache.get(
            key, lambda: calculate_recall(at)
        )
        return {
            "at": at.isoformat(),
            "expected_recalls": list(totals),
            "reviewed_cards": list(sizes),
        }

    opening = {
        **recall_by_tier(bundle.start),
        "scheduling_target": config["retention"],
    }
    projection = (
        opening if bundle.recall_at == bundle.start else recall_by_tier(bundle.recall_at)
    )
    auto = config["protection_timing"] == "planner"
    policy = Policy(1, 1.0 if auto else int(config["reserve"]) / 100)
    candidates: int | None = 0 if auto else None
    plan = None
    reference_policy = policy
    strategies = tuple(cast(list[str], config["strategies"]))
    comparison = (
        CardComparison(planner, int(config["seed"]))
        if set(COMPARED_STRATEGIES) <= set(strategies)
        else None
    )
    planner_key = _planner_cache_key(planner, full_key)
    optimized_trace: StrategyTrace | None = None
    if auto and (
        config.get("reverse") is None
        and any(
            strategy in (FULLY_OPTIMIZED, FSRS_PLUS_OPTIMIZED)
            for strategy in strategies
        )
    ):
        report("Searching candidate policies. Large searches can take substantially longer.")
        search_begin = perf_counter()
        plan, optimized_trace = _cached_protection_search(
            planner, planner_key, comparison, report, show_progress
        )
        policy, candidates = plan.adaptive.policy, plan.candidates_evaluated
        search_seconds = round(perf_counter() - search_begin, 2)
        reference_policy = policy
        if (
            planner.options.relearning_thresholds
            and FSRS_PLUS_OPTIMIZED in strategies
        ):
            report("Searching the baseline protection policy for the hybrid strategy")
            reference_planner = RevisionPlanner(
                snapshot,
                planner.scenario,
                _without_relearning(planner.options),
                memory=planner.scheduler.memory,
                grades=planner.scheduler.grades,
            )
            reference_planner.scheduler.batch_scorer = planner.scheduler.batch_scorer
            reference_plan, _ = _cached_protection_search(
                reference_planner,
                _planner_cache_key(reference_planner, full_key),
                None,
                report,
                show_progress,
                prefix="Hybrid baseline: ",
            )
            reference_policy = reference_plan.adaptive.policy
    else:
        search_seconds = 0.0
    results: dict[str, Any] = {}
    traces: dict[str, StrategyTrace] = {}
    for index, strategy in enumerate(strategies, 1):
        phase = f"Strategy {index} of {len(strategies)} · {strategy.replace('_', ' ')}"
        stage = {
            "id": f"strategy:{strategy}",
            "label": strategy.replace("_", " "),
            "index": index,
            "count": len(strategies),
        }
        report(phase)
        show_progress(phase, 0, 0, unit="work units", stage=stage)
        begin = perf_counter()
        selected = (
            policy
            if strategy == FULLY_OPTIMIZED
            else replace(reference_policy, workload_fraction=1.0)
        )
        if plan is not None and strategy == FULLY_OPTIMIZED:
            evaluation, elapsed = plan.adaptive, search_seconds
            if comparison is not None and optimized_trace is not None:
                traces[strategy] = optimized_trace
        else:
            trace_required = (
                comparison is not None and strategy in COMPARED_STRATEGIES
            )
            def compute_strategy(
                strategy: str = strategy,
                phase: str = phase,
                selected: Policy = selected,
                trace_required: bool = trace_required,
                stage_meta: dict[str, object] = stage,
            ) -> tuple[Any, StrategyTrace | None]:
                return _evaluate_strategy(
                    planner,
                    comparison if trace_required else None,
                    selected,
                    int(config["rollouts"]),
                    int(auto),
                    strategy,
                    phase,
                    show_progress,
                    stage=stage_meta,
                )

            def report_hit(strategy: str = strategy) -> None:
                report(f"Reusing {strategy.replace('_', ' ')} results")

            evaluation, trace = _strategy_cache.get(
                (
                    planner_key,
                    strategy,
                    selected,
                    config["rollouts"],
                    int(auto),
                    trace_required,
                ),
                compute_strategy,
                on_hit=report_hit,
            )
            if trace is not None:
                traces[strategy] = trace
            elapsed = round(perf_counter() - begin, 2)
        results[strategy] = {**asdict(evaluation), "seconds": elapsed}
    effective_inputs = {
        "collection": {
            "source": (
                "profile card snapshot"
                if source == "profile"
                else "synthetic FSRS card snapshot"
            ),
            "card_count": len(snapshot.cards),
            "tiers": initial,
        },
        "calendar": {
            "exam": bundle.exam.isoformat(),
            "revision_start": bundle.start.isoformat(),
            "time_zone": planner.scenario.time_zone,
            "study_day_boundary_hour": planner.scenario.day_start_hour,
            "blackouts": [str(day) for day in planner.scenario.blackout_dates],
            "daily_attempt_caps": {
                str(day): bundle.overrides.get(day, config["cap"])
                for day in planner.days
            },
            "total_attempt_cap": planner.scenario.total_attempt_cap,
            "daily_study_seconds": planner.scenario.daily_time_cap_seconds,
        },
        "fsrs": {
            "scheduling_target": preset.desired_retention,
            "starting_snapshot_target": opening["scheduling_target"] / 100,
            "parameters": list(preset.parameters),
            "maximum_interval_days": preset.maximum_interval_days,
            "learning_steps_seconds": list(preset.learning_steps_seconds),
            "relearning_steps_seconds": list(preset.relearning_steps_seconds),
            "grade_model": planner.scheduler.grades.model_id,
            "preset_count": len(snapshot.presets),
        },
        "study": {
            "new_card_policy": bundle.intake.mode,
            "daily_new_cap": (
                bundle.intake.maximum_per_day
                if bundle.intake.mode == "capped"
                else None
            ),
            "allowed_new_tiers": (
                bundle.allowed_new if bundle.intake.mode != "none" else ()
            ),
            "normalized_deck_factors": [
                factor for _, factor in planner.options.deck_factors
            ],
            "planner_options": asdict(planner.options),
            "scoring_workers": workers,
            "protected_tiers": sorted(planner.floors),
            "pre_revision": pre_revision,
            "pre_revision_assumption": assumption,
            "recall_projection_at": bundle.recall_at.isoformat(),
        },
        "strategies": {
            name: row["policy"] for name, row in results.items()
        },
    }
    result = {
        "config": config,
        "source": source,
        "requested_source": requested_source,
        "notice": notice,
        "synthetic": source == "synthetic",
        "initial": initial,
        "study_days": [str(day) for day in planner.days],
        "engine": planner.scheduler.memory.engine_version,
        "grade_model": planner.scheduler.grades.model_id,
        "candidates": candidates,
        "seed": config["seed"] + int(auto),
        "results": results,
        "pre_revision": pre_revision,
        "pre_revision_assumption": assumption,
        "starting_recall": opening,
        "no_study_projection": projection,
        "effective_inputs": effective_inputs,
        "snapshot_fingerprint": planner.snapshot.fingerprint(),
        "card_comparison": (
            comparison.result(
                traces[COMPARED_STRATEGIES[0]],
                traces[COMPARED_STRATEGIES[1]],
                results,
            )
            if comparison is not None
            and all(name in traces for name in COMPARED_STRATEGIES)
            else None
        ),
    }
    _check_size(result)
    return cast(dict[str, Any], json_safe(result))


def _cached_protection_search(
    planner: RevisionPlanner,
    key: Any,
    comparison: CardComparison | None,
    report: Report,
    show_progress: Callable[..., None],
    *,
    prefix: str = "",
) -> tuple[Any, StrategyTrace | None]:
    def compute() -> tuple[Any, StrategyTrace | None]:
        traces: dict[Any, StrategyTrace] = {}
        def progress_callback(
            phase: str,
            completed: int,
            total: int,
            done: int,
            work_total: int,
        ) -> None:
            show_progress(
                prefix + phase,
                completed,
                total,
                done,
                work_total,
                unit="policies",
            )
        if comparison is None:
            plan = planner.plan(progress=progress_callback)
            return plan, None
        active = comparison

        def trace_for_policy(policy: Any) -> Any:
            trace = traces[policy] = active.strategy()
            return trace.rollout

        plan = planner.plan(
            progress=progress_callback,
            trace_for_policy=trace_for_policy,
        )
        return plan, traces.get(plan.adaptive.policy)

    return _protection_cache.get(
        (key, comparison is not None),
        compute,
        on_hit=lambda: report(prefix + "Reusing protection search results"),
    )


def _evaluate_strategy(
    planner: RevisionPlanner,
    comparison: CardComparison | None,
    policy: Policy,
    rollouts: int,
    offset: int,
    strategy: str,
    phase: str,
    show_progress: Callable[..., None],
    *,
    stage: dict[str, object] | None = None,
) -> tuple[Any, StrategyTrace | None]:
    trace = comparison.strategy() if comparison is not None else None
    evaluation = planner._evaluate(
        policy,
        rollouts,
        offset,
        strategy=strategy,
        progress=lambda completed, total: show_progress(
            phase, completed, total, unit="work units", stage=stage
        ),
        trace_factory=trace.rollout if trace is not None else None,
    )
    return evaluation, trace


def _replay_history(
    planner: RevisionPlanner,
    as_of: date,
    missed: frozenset[date],
    elapsed_days: frozenset[date],
    report: Report,
) -> tuple[MemorySnapshot, Progress]:
    report("Replaying regular FSRS on elapsed study days")
    cards: dict[str, Any] = {}
    counts: dict[str, int] = {}
    _, used, _, _ = planner._rollout(
        Policy(1, 1.0),
        missed,
        planner.options.seed,
        strategy=REGULAR_FSRS,
        final_cards=cards,
        before_day=as_of,
        final_attempt_counts=counts,
    )
    started = frozenset(
        card_id
        for card_id, card in cards.items()
        if planner.cards[card_id].state.name == "NEW" and card.state.name != "NEW"
    )
    progress = Progress(
        missed=missed,
        attended=elapsed_days - missed,
        attempts_before_today=used,
        seconds_before_today=used * planner.options.attempt_seconds,
        newly_started_ids=started,
        revision_attempt_counts=tuple(sorted(counts.items())),
    )
    snapshot = replace(
        planner.snapshot,
        created_at=planner.calendar.day_start(as_of),
        cards=tuple(
            cards.get(card.card_id, card) for card in planner.snapshot.cards
        ),
    )
    return snapshot, progress


def _run_reverse(
    config: dict[str, Any],
    *,
    source: str,
    requested_source: str,
    notice: str | None,
    planner: RevisionPlanner,
    bundle: ScenarioBundle,
    initial: list[dict[str, int]],
    report: Report,
    show_progress: Callable[..., None],
    full_key: Any,
) -> dict[str, Any]:
    observed_at = planner.snapshot.created_at
    strategy, projection_cap = _pre_revision_settings(config)
    request = cast(dict[str, Any], config["reverse"])
    goal = request["goal"]
    method = (
        request.get("workload_search")
        if goal in ("workload", "catch_up")
        else None
    )
    start_method = request.get("start_search") if goal == "start" else None
    intake_method = request.get("intake_search") if goal == "intake" else None
    frontier_mode = request.get("frontier_mode") if goal == "frontier" else None
    if frontier_mode == "fixed_start":
        method = "automatic"
    elif frontier_mode == "fixed_cap":
        start_method = "automatic"
    automatic = method == "automatic"
    calendar = planner.calendar
    scenario = planner.scenario
    exam_day = calendar.study_day(scenario.exam_at)
    original_start = calendar.study_day(scenario.plan_start_at)
    observed_day = calendar.study_day(planner.snapshot.created_at)
    reverse_projected = False

    def rebuild(
        snapshot: MemorySnapshot,
        scenario: Any,
        progress: Progress | None = None,
    ) -> RevisionPlanner:
        candidate = RevisionPlanner(
            snapshot,
            scenario,
            planner.options,
            progress=progress,
            memory=planner.scheduler.memory,
            grades=planner.scheduler.grades,
        )
        candidate.scheduler.batch_scorer = planner.scheduler.batch_scorer
        return candidate

    caps: list[int] = []
    if method == "full_scan":
        caps = list(
            range(int(request["workload_min"]), int(request["workload_max"]) + 1)
        )
    elif frontier_mode == "fixed_cap":
        caps = [int(request["frontier_cap"])]
    elif goal in ("workload", "catch_up", "frontier") and not automatic:
        caps = _candidate_grid(request, "daily_caps")
    if goal in ("start", "frontier"):
        starts = [
            exam_day - timedelta(days=offset) for offset in _start_offsets(
                request, int(config["days"]), exam_day
            )
        ]
        if source == "profile":
            starts = [day for day in starts if day >= observed_day]
            if not starts:
                raise ValueError(
                    "No eligible start date remains from today onward."
                )
        pre_revision = strategy
    else:
        starts = []
        pre_revision = None
    if goal == "intake":
        if not planner.options.allowed_new_tiers:
            raise ValueError(
                "Enable new starts for at least one tier before searching intake."
            )
        new_caps: list[int] | None
        if intake_method == "manual":
            new_caps = _candidate_grid(request, "new_caps")
        elif intake_method == "full_scan":
            new_caps = list(
                range(int(request["intake_min"]), int(request["intake_max"]) + 1)
            )
        else:
            new_caps = None
        intake_ceiling = (
            int(new_intake_ceiling(planner)) if new_caps is None else None
        )
    else:
        new_caps = None
        intake_ceiling = None
    progress_state: Progress | None = None
    snapshot = planner.snapshot
    history = None
    if goal == "catch_up":
        raw_missed = request.get("missed_dates", [])
        if not isinstance(raw_missed, list) or not all(
            isinstance(day, str) for day in raw_missed
        ):
            raise ValueError("Enter missed study dates as YYYY-MM-DD.")
        as_of = date.fromisoformat(cast(str, request.get("as_of") or ""))
        missed = frozenset(date.fromisoformat(day) for day in raw_missed)
        elapsed_days = frozenset(day for day in planner.days if day < as_of)
        if not original_start < as_of < exam_day or not any(
            day >= as_of for day in planner.days
        ):
            raise ValueError(
                "Choose a catch-up date after revision starts with study days remaining."
            )
        if not missed <= elapsed_days:
            raise ValueError(
                "Missed dates must be eligible study dates before the catch-up date."
            )
        replay_key = (
            _planner_cache_key(planner, full_key),
            as_of,
            missed,
        )
        snapshot, progress_state = _history_cache.get(
            replay_key,
            lambda: _replay_history(planner, as_of, missed, elapsed_days, report),
            on_hit=lambda: report("Reusing the catch-up study history"),
        )
        full_key = ("catch_up", replay_key)
        history = {
            "as_of": str(as_of),
            "attended": sorted(map(str, progress_state.attended)),
            "missed": sorted(map(str, missed)),
            "attempts": progress_state.attempts_before_today,
            "new_starts": len(progress_state.newly_started_ids),
            "prior_daily_cap": config["cap"],
            "assumption": "Synthetic regular FSRS replay on elapsed eligible days",
        }
    if goal in ("workload", "catch_up", "frontier") and bundle.overrides:
        default_cap = 2**53 - 1 if automatic else caps[-1]
        scenario = replace(
            scenario,
            daily_attempt_caps={
                day: bundle.overrides.get(day, default_cap)
                for day in planner.original_days
            },
        )
    if snapshot is not planner.snapshot or scenario is not planner.scenario:
        planner = rebuild(snapshot, scenario, progress_state)
    if history is not None:
        history["remaining_miss_allowance"] = planner.remaining
    if (
        source == "profile"
        and goal in ("workload", "intake")
        and strategy == "regular_fsrs"
        and planner.scenario.plan_start_at > planner.snapshot.created_at
    ):
        start_day = calendar.study_day(planner.scenario.plan_start_at)
        planner = planner_at_revision_start(
            planner,
            start_day,
            pre_revision=strategy,
            pre_revision_daily_cap=projection_cap,
        )
        scenario = planner.scenario
        snapshot = planner.snapshot
        reverse_projected = True
    total = (
        AUTOMATIC_WORKLOAD_CHECKS
        if automatic
        else {
            "workload": lambda: len(caps),
            "catch_up": lambda: len(caps),
            "start": lambda: (
                min(len(starts), AUTOMATIC_START_CHECKS)
                if start_method == "automatic"
                else len(starts)
            ),
            "frontier": lambda: (
                min(len(starts), AUTOMATIC_START_CHECKS)
                if start_method
                else len(caps) * len(starts)
            ),
            "intake": lambda: (
                min(int(intake_ceiling or 0) + 1, AUTOMATIC_INTAKE_CHECKS)
                if new_caps is None
                else len(new_caps)
            ),
        }[goal]()
    )
    visited = 0
    stage = {
        "id": "backward",
        "label": "Backward search",
        "index": 1,
        "count": 1,
    }

    def on_candidate(value: Any) -> None:
        nonlocal visited
        show_progress(
            f"Testing candidate {value}",
            visited,
            total,
            unit="candidates",
            stage=stage,
        )
        visited += 1

    def memoize(
        scenario: Any,
        options: Options,
        progress: Progress,
        point: Any,
        compute: Callable[[], Any],
    ) -> Any:
        key = (
            full_key,
            json.dumps(scenario.to_dict(), sort_keys=True),
            options,
            progress,
            point,
        )
        return _candidate_cache.get(
            key,
            compute,
            on_hit=lambda: show_progress(
                f"Reusing candidate {point[1]}",
                visited,
                total,
                unit="candidates",
                stage=stage,
            ),
        )

    kwargs: dict[str, Any] = {"on_candidate": on_candidate, "memoize": memoize}
    # A configured date keeps its own cap while the candidate cap applies elsewhere.
    overrides = bundle.overrides or None
    prior = config["cap"] if goal == "catch_up" else None
    additional = None
    workload = None
    if frontier_mode == "fixed_start":
        report("Preparing the fixed revision start")
        planner = planner_at_revision_start(
            planner,
            starts[0],
            pre_revision=pre_revision,
            pre_revision_daily_cap=projection_cap,
        )
        scenario = planner.scenario
        full_key = (
            full_key,
            starts[0],
            pre_revision,
            projection_cap,
        )
    if method is not None:
        workload = {"method": method}
        if automatic:
            ceiling = workload_ceiling(planner, date_overrides=overrides)
            report("Estimating the daily cap from expected recall gains")
            search, estimate = automatic_daily_workload(
                planner,
                ceiling,
                reference_cap=prior,
                date_overrides=overrides,
                **kwargs,
            )
            workload.update(
                estimated_cap=estimate,
                ceiling=ceiling,
                check_budget=AUTOMATIC_WORKLOAD_CHECKS,
            )
        else:
            find = (
                scan_daily_workload if method == "full_scan" else find_daily_workload
            )
            search = find(planner, caps, date_overrides=overrides, **kwargs)
        searches = [(None, search)]
        if prior is not None and search.best is not None:
            additional = max(0, search.best.daily_cap - prior)
    elif goal == "intake":
        searches = [(None, max_new_intake(planner, new_caps, **kwargs))]
    else:
        kwargs.update(
            pre_revision=pre_revision,
            pre_revision_daily_cap=projection_cap,
            date_overrides=overrides,
        )
        if goal == "start" or frontier_mode == "fixed_cap":
            cap = (
                request["frontier_cap"]
                if frontier_mode == "fixed_cap"
                else config["cap"]
            )
            searches = [
                (
                    None,
                    find_revision_start(
                        planner, starts, cap, method=start_method, **kwargs
                    ),
                )
            ]
        else:
            searches = start_workload_frontier(
                planner, starts, caps, **kwargs
            )
    rows = []
    for cap, search in searches:
        points = []
        for point in search.points:
            plan = point.plan
            points.append(
                {
                    "candidate": (
                        str(point.value) if isinstance(point.value, date) else point.value
                    ),
                    "best": point is search.best,
                    "passed": point.passed,
                    "unavailable_reason": point.unavailable_reason,
                    "usable_days": point.usable_days,
                    "calendar_days_before_exam": point.calendar_days_before_exam,
                    "daily_cap": point.daily_cap,
                    "attempts_per_day": point.expected_attempts_per_day,
                    "new_starts": point.expected_new_starts,
                    "study_days": (
                        [str(day) for day in plan.eligible_days] if plan else []
                    ),
                    "policy": asdict(plan.adaptive.policy) if plan else None,
                    "forecasts": (
                        [asdict(forecast) for forecast in plan.adaptive.forecasts]
                        if plan
                        else []
                    ),
                }
            )
        rows.append(
            {
                "daily_cap": cap,
                "status": search.status,
                "points": points,
                "requested": [
                    str(value) if isinstance(value, date) else value
                    for value in search.requested
                ],
            }
        )
    if goal == "catch_up":
        status = "catch_up_fixed"
        effective = "regular_fsrs"
        applied = True
        from_at: datetime | None = observed_at
        to_at: datetime | None = None
        note = "Catch-up always replays regular FSRS on elapsed days."
    elif goal in ("start", "frontier"):
        status = "search"
        effective = strategy
        applied = strategy == "regular_fsrs"
        from_at = observed_at
        to_at = None
        note = None
    elif source == "synthetic":
        status = "synthetic"
        effective = "no_study"
        applied = False
        from_at = None
        to_at = None
        note = "Synthetic collections start at the revision window."
    elif strategy == "no_study":
        status = "no_study"
        effective = "no_study"
        applied = False
        from_at = observed_at
        to_at = scenario.plan_start_at
        note = None
    elif reverse_projected:
        status = "projected"
        effective = "regular_fsrs"
        applied = True
        from_at = observed_at
        to_at = scenario.plan_start_at
        note = None
    else:
        status = "not_applicable"
        effective = "no_study"
        applied = False
        from_at = None
        to_at = None
        note = None
    assumption = _pre_revision_assumption(
        config,
        status=status,
        effective=effective,
        applied=applied,
        observed_at=from_at,
        start=to_at,
        note=note,
    )
    result = {
        "config": config,
        "source": source,
        "requested_source": requested_source,
        "notice": notice,
        "synthetic": source == "synthetic",
        "goal": goal,
        "pre_revision_assumption": assumption,
        "searches": rows,
        "history": history,
        "workload": workload,
        "start_search": {"method": start_method} if start_method else None,
        "frontier_mode": frontier_mode,
        "intake_search": (
            {"method": intake_method, "ceiling": intake_ceiling}
            if goal == "intake"
            else None
        ),
        "prior_daily_cap": prior,
        "additional_daily_capacity": additional,
        "snapshot_fingerprint": planner.snapshot.fingerprint(),
        "effective_inputs": {
            "engine": planner.scheduler.memory.engine_version,
            "grade_model": planner.scheduler.grades.model_id,
            "seed": planner.options.seed + planner.options.search_rollouts,
            "collection": initial,
            "exam": scenario.exam_at.isoformat(),
            "observed_at": snapshot.created_at.isoformat(),
            "pre_revision_assumption": assumption,
            "revision_start": scenario.plan_start_at.isoformat(),
            "blackouts": sorted(map(str, scenario.blackout_dates)),
            "date_caps": {str(day): cap for day, cap in bundle.overrides.items()},
            "total_attempt_cap": scenario.total_attempt_cap,
            "daily_time_cap_seconds": scenario.daily_time_cap_seconds,
            "fsrs_preset": asdict(next(iter(snapshot.presets.values()))),
            "options": asdict(planner.options),
            "history": history,
        },
    }
    _check_size(result)
    return cast(dict[str, Any], json_safe(result))


def _candidate_grid(request: Mapping[str, Any], key: str) -> list[int]:
    values = request.get(key)
    if not isinstance(values, list) or not values:
        raise ValueError(f"Enter one or more candidates for {key.replace('_', ' ')}.")
    for value in values:
        if type(value) is not int or value < 0:
            raise ValueError(f"Enter whole-number candidates for {key.replace('_', ' ')}.")
    return sorted(set(values))


def _start_offsets(
    request: Mapping[str, Any], days: int, exam_day: date
) -> list[int]:
    goal = request.get("goal")
    if goal == "start" and request.get("start_search") in ("automatic", "full_scan"):
        return list(
            range(
                int(request.get("start_min", 1)),
                int(request.get("start_max", days)) + 1,
            )
        )
    if goal == "frontier" and request.get("frontier_mode") == "fixed_start":
        frontier = date.fromisoformat(cast(str, request["frontier_date"]))
        return [(exam_day - frontier).days]
    if goal == "frontier" and request.get("frontier_mode") == "fixed_cap":
        return list(range(1, int(request.get("start_max", days)) + 1))
    values = request.get("days_before_exam", [])
    if not isinstance(values, list):
        return []
    return [int(value) for value in values]


def _check_size(result: dict[str, Any]) -> None:
    try:
        encoded = json.dumps(json_safe(result), allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise RevisionResultTooLarge("The simulation result is not JSON-safe.") from exc
    if len(encoded.encode("utf-8")) > MAX_RESULT_BYTES:
        raise RevisionResultTooLarge(
            "The simulation result is too large to return. Reduce the collection or window."
        )


__all__ = ["run_request"]
