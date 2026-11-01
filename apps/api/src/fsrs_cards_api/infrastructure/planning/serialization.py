"""JSON round-trips for exam_revision domain objects.

Normalized plan rows support querying; the full request and plan JSON preserve
every policy field without loss.
"""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Any
from uuid import UUID

from exam_revision.domain.models import (
    CapacityEstimate,
    CapacityObservation,
    ExamTarget,
    Plan,
    PlanAdjustment,
    PlanDay,
    PlanDiff,
    PlanId,
    PlannedReview,
    PlanRequest,
    PrioritySpec,
    RetentionForecast,
    RevisionScope,
)
from exam_revision.domain.policies import (
    AdjustmentKind,
    CapacitySource,
    Confidence,
    DayType,
    FailurePolicy,
    ForecastModelKind,
    ObservationSource,
    PostDeadlinePolicy,
    ReplanReason,
    ReviewReason,
    RiskPreference,
)
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_day import StudyDay


def _day(value: StudyDay) -> str:
    return value.value.isoformat()


def _parse_day(value: str) -> StudyDay:
    return StudyDay(date.fromisoformat(value))


def _instant(value: datetime) -> str:
    return value.isoformat()


def _parse_instant(value: str) -> datetime:
    return datetime.fromisoformat(value)


def forecast_to_dict(forecast: RetentionForecast) -> dict[str, Any]:
    return {
        "mean": forecast.mean,
        "median": forecast.median,
        "p10": forecast.p10,
        "share_at_or_above_target": forecast.share_at_or_above_target,
        "coverage": forecast.coverage,
        "cards_reviewed": forecast.cards_reviewed,
        "cards_skipped": forecast.cards_skipped,
        "model": forecast.model.value,
        "weighted": forecast.weighted,
    }


def forecast_from_dict(data: dict[str, Any]) -> RetentionForecast:
    return RetentionForecast(
        mean=float(data["mean"]),
        median=float(data["median"]),
        p10=float(data["p10"]),
        share_at_or_above_target=float(data["share_at_or_above_target"]),
        coverage=float(data["coverage"]),
        cards_reviewed=int(data["cards_reviewed"]),
        cards_skipped=int(data["cards_skipped"]),
        model=ForecastModelKind(data["model"]),
        weighted=bool(data.get("weighted", False)),
    )


def capacity_to_dict(capacity: CapacityEstimate) -> dict[str, Any]:
    return {
        "reviews_per_day": capacity.reviews_per_day,
        "minutes_per_day": capacity.minutes_per_day,
        "source": capacity.source.value,
        "valid_days": capacity.valid_days,
        "confidence": capacity.confidence.value,
        "window_days": capacity.window_days,
        "seconds_per_review": capacity.seconds_per_review,
        "censored_days": capacity.censored_days,
    }


def capacity_from_dict(data: dict[str, Any]) -> CapacityEstimate:
    return CapacityEstimate(
        reviews_per_day=float(data["reviews_per_day"]),
        minutes_per_day=(
            None
            if data.get("minutes_per_day") is None
            else float(data["minutes_per_day"])
        ),
        source=CapacitySource(data["source"]),
        valid_days=int(data["valid_days"]),
        confidence=Confidence(data["confidence"]),
        window_days=int(data["window_days"]),
        seconds_per_review=(
            None
            if data.get("seconds_per_review") is None
            else float(data["seconds_per_review"])
        ),
        censored_days=int(data.get("censored_days", 0)),
    )


def request_to_dict(request: PlanRequest) -> dict[str, Any]:
    priority = None
    if request.priority is not None:
        priority = {
            "card_weights": [
                [str(card_id), weight]
                for card_id, weight in request.priority.card_weights
            ],
            "preset_weights": [
                [str(preset_id), weight]
                for preset_id, weight in request.priority.preset_weights
            ],
            "default_weight": request.priority.default_weight,
        }
    return {
        "user_id": str(request.user_id),
        "target": {
            "at_utc": _instant(request.target.at_utc),
            "timezone": request.target.timezone,
            "label": request.target.label,
        },
        "start_day": _day(request.start_day),
        "available_days": request.available_days,
        "target_retention": request.target_retention,
        "include_target_day": request.include_target_day,
        "risk_preference": request.risk_preference.value,
        "time_per_day_minutes": request.time_per_day_minutes,
        "scope": {
            "preset_ids": [str(value) for value in request.scope.preset_ids],
            "card_ids": [str(value) for value in request.scope.card_ids],
            "tags": list(request.scope.tags),
            "include_new_cards": request.scope.include_new_cards,
            "exclude_card_ids": [
                str(value) for value in request.scope.exclude_card_ids
            ],
        },
        "priority": priority,
        "failure_policy": request.failure_policy.value,
        "blackout_days": [_day(day) for day in request.blackout_days],
        "session_time_local": request.session_time_local.isoformat(),
        "allow_second_pass": request.allow_second_pass,
        "max_reviews_per_day": request.max_reviews_per_day,
        "post_deadline_policy": request.post_deadline_policy.value,
    }


def request_from_dict(data: dict[str, Any]) -> PlanRequest:
    priority_data = data.get("priority")
    priority = (
        PrioritySpec(
            card_weights=tuple(
                (CardId(UUID(card_id)), float(weight))
                for card_id, weight in priority_data["card_weights"]
            ),
            preset_weights=tuple(
                (PresetId(UUID(preset_id)), float(weight))
                for preset_id, weight in priority_data["preset_weights"]
            ),
            default_weight=float(priority_data["default_weight"]),
        )
        if priority_data is not None
        else None
    )
    scope_data = data["scope"]
    return PlanRequest(
        user_id=UserId(UUID(data["user_id"])),
        target=ExamTarget(
            at_utc=_parse_instant(data["target"]["at_utc"]),
            timezone=data["target"]["timezone"],
            label=data["target"].get("label"),
        ),
        start_day=_parse_day(data["start_day"]),
        available_days=int(data["available_days"]),
        target_retention=data.get("target_retention"),
        include_target_day=bool(data.get("include_target_day", False)),
        risk_preference=RiskPreference(data.get("risk_preference", "mean")),
        time_per_day_minutes=data.get("time_per_day_minutes"),
        scope=RevisionScope(
            preset_ids=tuple(
                PresetId(UUID(value)) for value in scope_data.get("preset_ids", [])
            ),
            card_ids=tuple(
                CardId(UUID(value)) for value in scope_data.get("card_ids", [])
            ),
            tags=tuple(scope_data.get("tags", [])),
            include_new_cards=bool(scope_data.get("include_new_cards", False)),
            exclude_card_ids=tuple(
                CardId(UUID(value))
                for value in scope_data.get("exclude_card_ids", [])
            ),
        ),
        priority=priority,
        failure_policy=FailurePolicy(data.get("failure_policy", "immediate_relearn")),
        blackout_days=tuple(
            _parse_day(value) for value in data.get("blackout_days", [])
        ),
        session_time_local=time.fromisoformat(data.get("session_time_local", "09:00")),
        allow_second_pass=bool(data.get("allow_second_pass", True)),
        max_reviews_per_day=data.get("max_reviews_per_day"),
        post_deadline_policy=PostDeadlinePolicy(
            data.get("post_deadline_policy", "stop")
        ),
    )


def review_to_dict(review: PlannedReview) -> dict[str, Any]:
    return {
        "card_id": str(review.card_id),
        "study_day": _day(review.study_day),
        "reason": review.reason.value,
        "predicted_recall_before": review.predicted_recall_before,
        "predicted_recall_at_target": review.predicted_recall_at_target,
        "stability_before": review.stability_before,
        "priority_weight": review.priority_weight,
    }


def review_from_dict(data: dict[str, Any]) -> PlannedReview:
    return PlannedReview(
        card_id=CardId(UUID(data["card_id"])),
        study_day=_parse_day(data["study_day"]),
        reason=ReviewReason(data["reason"]),
        predicted_recall_before=float(data["predicted_recall_before"]),
        predicted_recall_at_target=float(data["predicted_recall_at_target"]),
        stability_before=float(data["stability_before"]),
        priority_weight=float(data["priority_weight"]),
    )


def plan_to_dict(plan: Plan) -> dict[str, Any]:
    return {
        "plan_id": str(plan.plan_id),
        "user_id": str(plan.user_id),
        "version": plan.version,
        "created_at": _instant(plan.created_at),
        "reason": plan.reason.value,
        "request": request_to_dict(plan.request),
        "days": [
            {
                "study_day": _day(day.study_day),
                "reviews": [review_to_dict(review) for review in day.reviews],
                "estimated_minutes": day.estimated_minutes,
            }
            for day in plan.days
        ],
        "skipped_card_ids": [str(card_id) for card_id in plan.skipped_card_ids],
        "adjustments": [
            {
                "card_id": str(adjustment.card_id),
                "old_day": (
                    None
                    if adjustment.old_day is None
                    else _day(adjustment.old_day)
                ),
                "new_day": (
                    None
                    if adjustment.new_day is None
                    else _day(adjustment.new_day)
                ),
                "kind": adjustment.kind.value,
                "reason": adjustment.reason,
            }
            for adjustment in plan.adjustments
        ],
        "forecast": forecast_to_dict(plan.forecast),
        "capacity": capacity_to_dict(plan.capacity),
    }


def plan_from_dict(data: dict[str, Any]) -> Plan:
    return Plan(
        plan_id=PlanId(UUID(data["plan_id"])),
        user_id=UserId(UUID(data["user_id"])),
        version=int(data["version"]),
        created_at=_parse_instant(data["created_at"]),
        reason=ReplanReason(data["reason"]),
        request=request_from_dict(data["request"]),
        days=tuple(
            PlanDay(
                study_day=_parse_day(day["study_day"]),
                reviews=tuple(
                    review_from_dict(review) for review in day["reviews"]
                ),
                estimated_minutes=float(day["estimated_minutes"]),
            )
            for day in data["days"]
        ),
        skipped_card_ids=tuple(
            CardId(UUID(card_id)) for card_id in data["skipped_card_ids"]
        ),
        adjustments=tuple(
            PlanAdjustment(
                card_id=CardId(UUID(adjustment["card_id"])),
                old_day=(
                    None
                    if adjustment.get("old_day") is None
                    else _parse_day(adjustment["old_day"])
                ),
                new_day=(
                    None
                    if adjustment.get("new_day") is None
                    else _parse_day(adjustment["new_day"])
                ),
                kind=AdjustmentKind(adjustment["kind"]),
                reason=adjustment["reason"],
            )
            for adjustment in data.get("adjustments", [])
        ),
        forecast=forecast_from_dict(data["forecast"]),
        capacity=capacity_from_dict(data["capacity"]),
    )


def observation_to_dict(observation: CapacityObservation) -> dict[str, Any]:
    return {
        "user_id": str(observation.user_id),
        "study_day": _day(observation.study_day),
        "reviews_completed": observation.reviews_completed,
        "minutes_used": observation.minutes_used,
        "queue_had_work": observation.queue_had_work,
        "marked_unusual": observation.marked_unusual,
        "is_blackout": observation.is_blackout,
        "source": observation.source.value,
        "day_type": observation.day_type.value,
        "seconds_per_review": observation.seconds_per_review,
    }


def observation_from_dict(data: dict[str, Any]) -> CapacityObservation:
    return CapacityObservation(
        user_id=UserId(UUID(data["user_id"])),
        study_day=_parse_day(data["study_day"]),
        reviews_completed=int(data["reviews_completed"]),
        minutes_used=(
            None if data.get("minutes_used") is None else float(data["minutes_used"])
        ),
        queue_had_work=bool(data["queue_had_work"]),
        marked_unusual=bool(data.get("marked_unusual", False)),
        is_blackout=bool(data.get("is_blackout", False)),
        source=ObservationSource(data.get("source", "review_logs")),
        day_type=DayType(data.get("day_type", "weekday")),
        seconds_per_review=(
            None
            if data.get("seconds_per_review") is None
            else float(data["seconds_per_review"])
        ),
    )


def diff_to_dict(diff: PlanDiff | None) -> dict[str, Any] | None:
    if diff is None:
        return None
    return {
        "added": [review_to_dict(review) for review in diff.added],
        "removed": [review_to_dict(review) for review in diff.removed],
        "moved": [
            {
                "card_id": str(item.card_id),
                "old_day": _day(item.old_day),
                "new_day": _day(item.new_day),
                "reason": item.reason.value,
            }
            for item in diff.moved
        ],
    }


def result_summary_to_dict(result: Any) -> dict[str, Any]:
    from exam_revision.domain.models import PlanResult

    assert isinstance(result, PlanResult)
    return {
        "feasible": result.feasible,
        "gap_to_target": result.gap_to_target,
        "warnings": [
            {
                "kind": warning.kind.value,
                "message": warning.message,
                "severity": warning.severity.value,
            }
            for warning in result.warnings
        ],
        "options": [
            {
                "kind": option.kind.value,
                "description": option.description,
                "required_reviews_per_day": option.required_reviews_per_day,
                "required_minutes_per_day": option.required_minutes_per_day,
                "expected_mean": option.expected_mean,
                "expected_p10": option.expected_p10,
                "cards_to_drop": option.cards_to_drop,
                "extra_days_needed": option.extra_days_needed,
            }
            for option in result.options
        ],
        "all_good_forecast": (
            forecast_to_dict(result.all_good_forecast)
            if result.all_good_forecast is not None
            else None
        ),
    }
