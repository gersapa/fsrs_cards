"""Initial Revision Simulator request derived from the profile's settings."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.exam_optimizer.revision import generic_preset
from fsrs_cards_api.infrastructure.fsrs_adapter.models import presets, user_settings

DEFAULT_WINDOW_DAYS = 30
DEFAULT_DAILY_ATTEMPT_CAP = 500
DEFAULT_TIME_ZONE = "UTC"
DEFAULT_DAY_START_HOUR = 4


def _preset_payload(session: Session, user_id: UserId) -> dict[str, object]:
    settings = session.execute(
        select(user_settings.c.timezone, user_settings.c.day_start_hour,
               user_settings.c.default_preset_id).where(
            user_settings.c.user_id == user_id
        )
    ).first()
    preset_id = None if settings is None else settings.default_preset_id
    if preset_id is None:
        return generic_preset()
    row = session.execute(
        select(
            presets.c.preset_id,
            presets.c.parameters,
            presets.c.desired_retention,
            presets.c.learning_steps,
            presets.c.relearning_steps,
            presets.c.maximum_interval,
            presets.c.enable_fuzzing,
            presets.c.version,
        ).where(presets.c.user_id == user_id, presets.c.preset_id == preset_id)
    ).first()
    if row is None:
        return generic_preset()
    return {
        "preset_id": str(row.preset_id),
        "parameters": list(cast(list[float], row.parameters)),
        "desired_retention": float(row.desired_retention),
        "learning_steps_seconds": [int(step) for step in cast(list[int], row.learning_steps)],
        "relearning_steps_seconds": [
            int(step) for step in cast(list[int], row.relearning_steps)
        ],
        "maximum_interval_days": int(row.maximum_interval),
        "enable_fuzzing": bool(row.enable_fuzzing),
        "version": int(row.version),
    }


def _settings(session: Session, user_id: UserId) -> tuple[str, int]:
    row = session.execute(
        select(user_settings.c.timezone, user_settings.c.day_start_hour).where(
            user_settings.c.user_id == user_id
        )
    ).first()
    if row is None:
        return DEFAULT_TIME_ZONE, DEFAULT_DAY_START_HOUR
    time_zone = str(row.timezone) or DEFAULT_TIME_ZONE
    try:
        ZoneInfo(time_zone)
    except (ZoneInfoNotFoundError, ValueError):
        time_zone = DEFAULT_TIME_ZONE
    return time_zone, int(row.day_start_hour)


def _local_start(now: datetime, time_zone: str, day_start_hour: int) -> datetime:
    zone = ZoneInfo(time_zone)
    local = now.astimezone(zone)
    start = local.replace(hour=day_start_hour, minute=0, second=0, microsecond=0)
    if start > local:
        start -= timedelta(days=1)
    return start


def _tier(
    studied: int,
    recall_target: float | None,
    *,
    stability_days: float = 120.0,
    difficulty: float = 5.0,
    importance_weight: float = 1.0,
) -> dict[str, object]:
    return {
        "studied": studied,
        "unseen": 0,
        "stability_days": stability_days,
        "difficulty": difficulty,
        "importance_weight": importance_weight,
        "recall_target": recall_target,
        "new_recall_goal": 0.0,
        "coverage_goal": 0.0,
        "allow_extra_new": False,
    }


def build_default_request(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    now: datetime,
) -> dict[str, object]:
    """Build the starting request from the profile's preset, timezone, and day start."""
    moment = now if now.tzinfo is not None else now.replace(tzinfo=UTC)
    with session_factory() as session:
        time_zone, day_start_hour = _settings(session, user_id)
        preset = _preset_payload(session, user_id)
    plan_start = _local_start(moment, time_zone, day_start_hour)
    exam_at = plan_start + timedelta(days=DEFAULT_WINDOW_DAYS)
    return {
        "schema_version": "0.1.0",
        "scenario": {
            "schema_version": "0.1.0",
            "scenario_id": f"revision-simulator-{user_id}",
            "exam_at": exam_at.isoformat(),
            "plan_start_at": plan_start.isoformat(),
            "time_zone": time_zone,
            "day_start_hour": day_start_hour,
            "allowed_study_dates": None,
            "blackout_dates": [],
            "daily_attempt_cap": DEFAULT_DAILY_ATTEMPT_CAP,
            "daily_attempt_caps": None,
            "total_attempt_cap": None,
            "daily_time_cap_seconds": None,
            "total_time_cap_seconds": None,
            "scope": {},
            "new_card_policy": {"mode": "none", "maximum_per_day": 0},
            "baseline": "no_extra_reviews",
        },
        "collection": {
            "tiers": [
                _tier(300, 0.95, importance_weight=2.0),
                _tier(600, 0.85),
                _tier(300, None),
            ],
            "preset": preset,
            "subject_id": str(user_id),
            "deck_ids": ["mock-deck-a", "mock-deck-b"],
            "deck_weights": [5.0, 5.0],
        },
        "options": {
            "mode": "protect_ab_maximize_c",
            "missed_fraction": 0.0,
            "missed_days": None,
            "pattern": "both",
            "minimum_joint_success": 1.0,
            "attempt_seconds": 12,
            "search_rollouts": 2,
            "validation_rollouts": 8,
            "seed": 193,
            "protect_c": False,
            "additional_new_tiers": [],
            "regular_new_per_day": 0,
            "new_minimum_recalls": [0.0, 0.0, 0.0],
            "coverage_minimum_recalls": [0.0, 0.0, 0.0],
            "maximize_new_starts": False,
            "allowed_new_tiers": None,
            "fixed_protection_quota": None,
            "reassess_vital_relearning": False,
            "vital_relearning_after": 3,
            "reassess_high_yield_relearning": False,
            "high_yield_relearning_after": 1,
            "timing_search": "soo",
        },
        "strategies": [
            "NO_REVIEWS",
            "REGULAR_FSRS",
            "FSRS_PLUS_OPTIMIZED",
            "FULLY_OPTIMIZED",
        ],
        "reverse": None,
        "recall_at": None,
        "card_sample_per_tier": 20,
    }


__all__ = ["build_default_request"]
