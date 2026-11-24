"""Read-only integration with ``fsrs_exam_optimizer``.

Only this package, the composition root, and tests may import the optimizer.
R2a provides snapshot/scenario/result adapters; it does not add API routes, UI,
plan persistence, or review-path changes.
"""

from __future__ import annotations

from fsrs_exam_optimizer import PolicyComparisonOptions

from .artifacts import (
    FittedObservationsModel,
    fit_observations_artifact,
    fitted_model_from_artifact,
)
from .errors import (
    ExamOptimizerError,
    GradeModelArtifactInvalid,
    GradeModelUnavailable,
    ScenarioInvalid,
    SnapshotUnavailable,
)
from .factory import (
    compare_for_user,
    evaluate_policy_for_user,
    optimize_for_user,
)
from .result import (
    ExamPlanActionView,
    ExamPlanDayView,
    ExamPlanView,
    PolicyComparisonView,
)
from .rolling import (
    read_completed_card_ids,
    read_progress_ledger,
    rolling_replan_for_user,
)
from .scenario import ExamPlanRequest, build_exam_scenario
from .snapshot import SnapshotScope, build_memory_snapshot, read_user_settings

__all__ = [
    "ExamOptimizerError",
    "ExamPlanActionView",
    "ExamPlanDayView",
    "ExamPlanRequest",
    "ExamPlanView",
    "FittedObservationsModel",
    "GradeModelArtifactInvalid",
    "GradeModelUnavailable",
    "PolicyComparisonOptions",
    "PolicyComparisonView",
    "ScenarioInvalid",
    "SnapshotScope",
    "SnapshotUnavailable",
    "build_exam_scenario",
    "build_memory_snapshot",
    "compare_for_user",
    "evaluate_policy_for_user",
    "fit_observations_artifact",
    "fitted_model_from_artifact",
    "optimize_for_user",
    "read_completed_card_ids",
    "read_progress_ledger",
    "read_user_settings",
    "rolling_replan_for_user",
]
