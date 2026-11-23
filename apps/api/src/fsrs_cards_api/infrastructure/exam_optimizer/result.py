"""Map a neutral ``ScheduleResult`` into an app-owned plan view."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fsrs_exam_optimizer import PolicyComparison, ScheduleResult


@dataclass(frozen=True, slots=True)
class ExamPlanActionView:
    card_id: str
    priority: int
    estimated_marginal_gain: float | None

    def to_dict(self) -> dict[str, object]:
        return {
            "card_id": self.card_id,
            "priority": self.priority,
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

    @classmethod
    def from_result(
        cls,
        result: ScheduleResult,
        *,
        source_fingerprint: str,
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
                            priority=action.priority,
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
    policies: tuple[str, ...]
    primary_comparison: str
    warnings: tuple[str, ...]
    payload: dict[str, Any]

    @classmethod
    def from_result(cls, result: PolicyComparison) -> PolicyComparisonView:
        return cls(
            run_id=result.run_id,
            scenario_id=result.scenario_id,
            snapshot_fingerprint=result.snapshot_fingerprint,
            policies=tuple(policy.value for policy in result.policies),
            primary_comparison=result.primary_comparison,
            warnings=tuple(result.warnings),
            payload=dict(result.to_dict()),
        )

    def to_dict(self) -> dict[str, object]:
        return dict(self.payload)
