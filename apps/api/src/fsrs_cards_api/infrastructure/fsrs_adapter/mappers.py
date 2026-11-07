"""Row/domain mapping for the fsrs-full adapter.

Mappers are the only place that knows how domain values encode into portable
SQL columns. Timestamps stay UTC; study days are stored as plain dates; step
lists are JSON arrays of whole seconds; FSRS weights are a JSON array.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import timedelta
from typing import Any

from fsrs_core.domain.card import Card
from fsrs_core.domain.config import DailyLimits, SchedulerConfig
from fsrs_core.domain.overrides import RetentionSource
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.ids import CardId, PresetId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay

Row = Mapping[Any, Any]


def _step_seconds(steps: tuple[timedelta, ...]) -> list[int]:
    return [int(step.total_seconds()) for step in steps]


def _steps_from_seconds(values: list[int] | tuple[int, ...]) -> tuple[timedelta, ...]:
    return tuple(timedelta(seconds=int(value)) for value in values)


def preset_to_values(preset: SchedulingPreset) -> dict[str, Any]:
    return {
        "preset_id": preset.id,
        "user_id": preset.user_id,
        "name": preset.name,
        "parameters": list(preset.scheduler.parameters),
        "desired_retention": preset.scheduler.desired_retention,
        "learning_steps": _step_seconds(preset.scheduler.learning_steps),
        "relearning_steps": _step_seconds(preset.scheduler.relearning_steps),
        "maximum_interval": preset.scheduler.maximum_interval,
        "enable_fuzzing": preset.scheduler.enable_fuzzing,
        "new_per_day": preset.limits.new_per_day,
        "reviews_per_day": preset.limits.reviews_per_day,
        "version": preset.version,
        "created_at": preset.created_at,
        "updated_at": preset.updated_at,
    }


def preset_from_row(row: Row) -> SchedulingPreset:
    return SchedulingPreset(
        id=PresetId(row["preset_id"]),
        user_id=UserId(row["user_id"]),
        name=row["name"],
        scheduler=SchedulerConfig(
            parameters=tuple(float(value) for value in row["parameters"]),
            desired_retention=row["desired_retention"],
            learning_steps=_steps_from_seconds(row["learning_steps"]),
            relearning_steps=_steps_from_seconds(row["relearning_steps"]),
            maximum_interval=row["maximum_interval"],
            enable_fuzzing=row["enable_fuzzing"],
        ),
        limits=DailyLimits(
            new_per_day=row["new_per_day"],
            reviews_per_day=row["reviews_per_day"],
        ),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        version=row["version"],
    )


def card_to_values(card: Card) -> dict[str, Any]:
    return {
        "card_id": card.id,
        "user_id": card.user_id,
        "preset_id": card.preset_id,
        "state": int(card.state),
        "step": card.step,
        "stability": card.stability,
        "difficulty": card.difficulty,
        "due": card.due,
        "last_review": card.last_review,
        "created_at": card.created_at,
        "updated_at": card.updated_at,
        "reps": card.reps,
        "lapses": card.lapses,
        "retention_override": card.retention_override,
        "version": card.version,
    }


def card_from_row(row: Row) -> Card:
    return Card(
        id=CardId(row["card_id"]),
        user_id=UserId(row["user_id"]),
        preset_id=PresetId(row["preset_id"]),
        state=State(row["state"]),
        step=row["step"],
        stability=row["stability"],
        difficulty=row["difficulty"],
        due=row["due"],
        last_review=row["last_review"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        reps=row["reps"],
        lapses=row["lapses"],
        retention_override=row["retention_override"],
        version=row["version"],
    )


def review_log_to_values(log: ReviewLog) -> dict[str, Any]:
    return {
        "log_id": log.id,
        "user_id": log.user_id,
        "card_id": log.card_id,
        "preset_id": log.preset_id,
        "preset_version": log.preset_version,
        "sequence": log.sequence,
        "parameters_hash": log.parameters_hash,
        "rating": int(log.rating),
        "review_time": log.review_time,
        "study_day": log.study_day.value,
        "timezone": log.timezone,
        "day_start_hour": log.day_start_hour,
        "utc_offset_minutes": log.utc_offset_minutes,
        "elapsed_study_days": log.elapsed_study_days,
        "elapsed_engine_days": log.elapsed_engine_days,
        "effective_desired_retention": log.effective_desired_retention,
        "retention_source": log.retention_source.value,
        "state_before": int(log.state_before),
        "step_before": log.step_before,
        "stability_before": log.stability_before,
        "difficulty_before": log.difficulty_before,
        "state_after": int(log.state_after),
        "step_after": log.step_after,
        "stability_after": log.stability_after,
        "difficulty_after": log.difficulty_after,
        "scheduled_interval_days": log.scheduled_interval_days,
        "scheduled_interval_seconds": log.scheduled_interval_seconds,
        "duration_ms": log.duration_ms,
        "created_at": log.created_at,
    }


def review_log_from_row(row: Row) -> ReviewLog:
    return ReviewLog(
        id=ReviewLogId(row["log_id"]),
        user_id=UserId(row["user_id"]),
        card_id=CardId(row["card_id"]),
        preset_id=PresetId(row["preset_id"]),
        preset_version=row["preset_version"],
        sequence=row["sequence"],
        parameters_hash=row["parameters_hash"],
        rating=Rating(row["rating"]),
        review_time=row["review_time"],
        study_day=StudyDay(row["study_day"]),
        timezone=row["timezone"],
        day_start_hour=row["day_start_hour"],
        utc_offset_minutes=row["utc_offset_minutes"],
        elapsed_study_days=row["elapsed_study_days"],
        elapsed_engine_days=row["elapsed_engine_days"],
        effective_desired_retention=row["effective_desired_retention"],
        retention_source=RetentionSource(row["retention_source"]),
        state_before=State(row["state_before"]),
        step_before=row["step_before"],
        stability_before=row["stability_before"],
        difficulty_before=row["difficulty_before"],
        state_after=State(row["state_after"]),
        step_after=row["step_after"],
        stability_after=row["stability_after"],
        difficulty_after=row["difficulty_after"],
        scheduled_interval_days=row["scheduled_interval_days"],
        scheduled_interval_seconds=row["scheduled_interval_seconds"],
        duration_ms=row["duration_ms"],
        created_at=row["created_at"],
    )


def settings_to_values(settings: UserSettings) -> dict[str, Any]:
    return {
        "user_id": settings.user_id,
        "timezone": settings.timezone,
        "day_start_hour": settings.day_start_hour,
        "default_preset_id": settings.default_preset_id,
        "version": settings.version,
    }


def settings_from_row(row: Row) -> UserSettings:
    return UserSettings(
        user_id=UserId(row["user_id"]),
        timezone=row["timezone"],
        day_start_hour=row["day_start_hour"],
        default_preset_id=(
            PresetId(row["default_preset_id"])
            if row["default_preset_id"] is not None
            else None
        ),
        version=row["version"],
    )
