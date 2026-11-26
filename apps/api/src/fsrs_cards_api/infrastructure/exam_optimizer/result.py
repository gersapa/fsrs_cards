"""Map a neutral ``ScheduleResult`` into an app-owned plan view."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any

from fsrs_exam_optimizer import (
    PolicyComparison,
    PolicyId,
    PolicyResult,
    ScheduleResult,
)


@dataclass(frozen=True, slots=True)
class ExamPlanActionView:
    card_id: str
    plan_order: int
    estimated_marginal_gain: float | None

    def to_dict(self) -> dict[str, object]:
        return {
            "card_id": self.card_id,
            "plan_order": self.plan_order,
            "estimated_marginal_gain": self.estimated_marginal_gain,
        }


@dataclass(frozen=True, slots=True)
class ExamPlanDayView:
    study_date: str
    actions: tuple[ExamPlanActionView, ...]
    expected_attempts: int
    attempt_cap: int | None
    remaining_budget: int | None

    def to_dict(self) -> dict[str, object]:
        return {
            "study_date": self.study_date,
            "actions": [action.to_dict() for action in self.actions],
            "expected_attempts": self.expected_attempts,
            "attempt_cap": self.attempt_cap,
            "remaining_budget": self.remaining_budget,
        }


@dataclass(frozen=True, slots=True)
class ExamPlanView:
    """The app-facing subset of one optimizer result.

    R2a does not persist this view; it is the boundary the future plan store and
    pane will use.
    """

    run_id: str
    scenario_id: str
    status: str
    engine_id: str
    engine_version: str
    memory_model_id: str
    memory_model_version: str
    snapshot_fingerprint: str
    source_fingerprint: str
    days: tuple[ExamPlanDayView, ...]
    predictions: dict[str, Any]
    warnings: tuple[str, ...]
    quality: dict[str, Any]
    grade_model: dict[str, Any] | None = None

    @classmethod
    def from_result(
        cls,
        result: ScheduleResult,
        *,
        source_fingerprint: str,
        grade_model: Mapping[str, Any] | None = None,
    ) -> ExamPlanView:
        return cls(
            run_id=result.run_id,
            scenario_id=result.scenario_id,
            status=result.status.value,
            engine_id=result.engine_id,
            engine_version=result.engine_version,
            memory_model_id=result.memory_model_id,
            memory_model_version=result.memory_model_version,
            snapshot_fingerprint=result.snapshot_fingerprint,
            source_fingerprint=source_fingerprint,
            days=tuple(
                ExamPlanDayView(
                    study_date=day.study_date.isoformat(),
                    actions=tuple(
                        ExamPlanActionView(
                            card_id=action.card_id,
                            plan_order=action.priority,
                            estimated_marginal_gain=action.estimated_marginal_gain,
                        )
                        for action in day.planned_actions
                    ),
                    expected_attempts=day.expected_attempts,
                    attempt_cap=day.attempt_cap,
                    remaining_budget=day.remaining_budget,
                )
                for day in result.daily_plan
            ),
            predictions=dict(result.predictions.to_dict()),
            warnings=tuple(result.warnings),
            quality=dict(result.quality),
            grade_model=None if grade_model is None else dict(grade_model),
        )

    @classmethod
    def from_policy_result(
        cls,
        comparison: PolicyComparison,
        result: PolicyResult,
        *,
        source_fingerprint: str,
        snapshot_card_count: int,
        request_optimizer: str,
        completed_reviews: int = 0,
        attempts_used_by_study_day: Mapping[date, int] | None = None,
        grade_model: Mapping[str, Any] | None = None,
    ) -> ExamPlanView:
        """Map one chosen policy result into the plan shape.

        The plan store already owns the supersede lifecycle, so a policy-backed
        active plan is just this mapping plus the normal record insert.
        """
        primary = comparison.comparisons.get("optimized_vs_regular")
        no_reviews = comparison.result_for(PolicyId.NO_REVIEWS)
        representative = comparison.evaluation_rollouts > 1
        predictions = {
            "estimate_kind": "policy_comparison",
            "policy": result.policy.value,
            "optimized_weighted_recall": result.weighted_recall,
            "optimized_unweighted_recall": result.unweighted_recall,
            "mean_terminal_recall": result.mean_terminal_recall,
            "no_extra_review_weighted_recall": (
                None if no_reviews is None else no_reviews.weighted_recall
            ),
            "delta_weighted_recall": (
                None if primary is None else primary.difference
            ),
            "delta_fraction_of_baseline": (
                None if primary is None else primary.relative
            ),
            "attempts_used": result.attempts_used,
            "attempts_allowed": result.attempts_allowed,
            "eligible_cards": snapshot_card_count,
            "request_optimizer": request_optimizer,
            "completed_reviews": completed_reviews,
            "attempts_used_by_study_day": {
                day.isoformat(): count
                for day, count in sorted(
                    (attempts_used_by_study_day or {}).items()
                )
            },
            "baseline": "no_extra_reviews",
            "denominator": "all_eligible_cards",
            "evaluation_rollouts": comparison.evaluation_rollouts,
            "daily_schedule_source": (
                "first_rollout" if representative else "single_rollout"
            ),
            "representative_rollout_schedule": representative,
        }
        warnings = tuple(result.warnings) + tuple(comparison.warnings)
        if representative and not any(
            "representative_rollout" in warning for warning in warnings
        ):
            warnings += (
                "representative_rollout_schedule: the daily schedule is the first "
                "evaluation rollout, not the mean; attempts are averaged across rollouts.",
            )
        return cls(
            run_id=comparison.run_id,
            scenario_id=comparison.scenario_id,
            status=result.status.value,
            engine_id=result.provenance.engine_id,
            engine_version=result.provenance.engine_version,
            memory_model_id=result.provenance.memory_model_id,
            memory_model_version=result.provenance.memory_model_version,
            snapshot_fingerprint=comparison.snapshot_fingerprint,
            source_fingerprint=source_fingerprint,
            days=tuple(
                ExamPlanDayView(
                    study_date=day.study_date.isoformat(),
                    actions=tuple(
                        ExamPlanActionView(
                            card_id=action.card_id,
                            plan_order=action.priority,
                            estimated_marginal_gain=action.estimated_marginal_gain,
                        )
                        for action in day.planned_actions
                    ),
                    expected_attempts=day.expected_attempts,
                    attempt_cap=day.attempt_cap,
                    remaining_budget=day.remaining_budget,
                )
                for day in result.daily_schedule
            ),
            predictions=predictions,
            warnings=warnings,
            quality={"policy_comparison": comparison.to_dict()},
            grade_model=None if grade_model is None else dict(grade_model),
        )

    def to_dict(self) -> dict[str, object]:
        return {
            "run_id": self.run_id,
            "scenario_id": self.scenario_id,
            "status": self.status,
            "engine_id": self.engine_id,
            "engine_version": self.engine_version,
            "memory_model_id": self.memory_model_id,
            "memory_model_version": self.memory_model_version,
            "snapshot_fingerprint": self.snapshot_fingerprint,
            "source_fingerprint": self.source_fingerprint,
            "days": [day.to_dict() for day in self.days],
            "predictions": self.predictions,
            "warnings": list(self.warnings),
            "quality": self.quality,
            "grade_model": self.grade_model,
        }


@dataclass(frozen=True, slots=True)
class PolicyComparisonView:
    """The app-facing subset of one shadow policy comparison.

    The full neutral payload is retained for diagnostics. This view is not
    persisted or exposed; it is the boundary the future shadow run will use.
    """

    run_id: str
    scenario_id: str
    snapshot_fingerprint: str
    source_fingerprint: str
    policies: tuple[str, ...]
    primary_comparison: str
    warnings: tuple[str, ...]
    payload: dict[str, Any]
    grade_model: dict[str, Any] | None = None

    @classmethod
    def from_result(
        cls,
        result: PolicyComparison,
        *,
        source_fingerprint: str,
        grade_model: Mapping[str, Any] | None = None,
    ) -> PolicyComparisonView:
        return cls(
            run_id=result.run_id,
            scenario_id=result.scenario_id,
            snapshot_fingerprint=result.snapshot_fingerprint,
            source_fingerprint=source_fingerprint,
            policies=tuple(policy.value for policy in result.policies),
            primary_comparison=result.primary_comparison,
            warnings=tuple(result.warnings),
            payload=dict(result.to_dict()),
            grade_model=None if grade_model is None else dict(grade_model),
        )

    def to_dict(self) -> dict[str, object]:
        return dict(self.payload)
