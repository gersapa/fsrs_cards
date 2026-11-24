"""Load a calibration observations export and fit a reusable grade model.

The app's readiness CLI writes ``exam_calibration_observations/1`` artifacts
(ADR 0187). This adapter parses one back through the optimizer's loader, checks
it belongs to the calling profile, fits the explicit personalized selection, and
returns only aggregate, content-free data: the fitted model's probabilities and
counts, the selection disclosure, and the export metadata. Per-review rows are
read in memory and are never returned, persisted, or logged.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    FittedGradeModel,
    InvalidScenario,
    load_calibration_observations,
    select_grade_model,
)

from .errors import GradeModelArtifactInvalid, GradeModelUnavailable
from .selection import grade_model_disclosure


@dataclass(frozen=True, slots=True)
class FittedObservationsModel:
    """A fitted model plus the aggregate provenance safe to store."""

    model: dict[str, Any]
    disclosure: dict[str, Any]
    export: dict[str, Any]
    model_id: str
    model_version: str
    source: str
    label: str
    artifact_hash: str
    personalized: bool
    sufficient: bool
    total_observations: int
    test_observations: int


def fit_observations_artifact(
    payload: object,
    *,
    user_id: UserId,
) -> FittedObservationsModel:
    """Validate, fit, and summarize one observations export.

    ``payload`` is the parsed JSON object. The export must belong to
    ``user_id``; the user id is compared and then discarded, never logged.
    """

    if not isinstance(payload, Mapping):
        raise GradeModelArtifactInvalid(
            "The calibration export must be a JSON object."
        )
    exported_user = payload.get("user_id")
    if exported_user is None or str(exported_user) != str(user_id):
        raise GradeModelArtifactInvalid(
            "The calibration export belongs to a different profile."
        )
    try:
        observations, metadata = load_calibration_observations(payload)
    except InvalidScenario as exc:
        raise GradeModelArtifactInvalid(str(exc)) from exc

    try:
        selection = select_grade_model(observations, personalized_opt_in=True)
    except InvalidScenario as exc:
        raise GradeModelArtifactInvalid(str(exc)) from exc
    if selection.mode != "personalized" or selection.report is None:
        raise GradeModelUnavailable(
            "The export does not contain enough observations to fit a model.",
            warnings=selection.warnings,
        )

    disclosure = grade_model_disclosure(selection)
    model = selection.model
    if not isinstance(model, FittedGradeModel):
        raise GradeModelUnavailable(
            "The optimizer did not return a fitted grade model.",
            warnings=selection.warnings,
        )
    report = selection.report
    sufficiency = selection.sufficiency
    return FittedObservationsModel(
        model=model.to_dict(),
        disclosure=disclosure,
        export=metadata.to_dict(),
        model_id=model.model_id,
        model_version=model.model_version,
        source=report.source,
        label=report.label.value,
        artifact_hash=model.artifact_hash,
        personalized=True,
        sufficient=selection.sufficient,
        total_observations=sufficiency.total_observations,
        test_observations=sufficiency.test_observations,
    )


def fitted_model_from_artifact(
    model: Mapping[str, object],
    disclosure: Mapping[str, object],
) -> tuple[FittedGradeModel, dict[str, Any]]:
    """Reconstruct a stored fitted model and its disclosure.

    The stored model contains only aggregate probabilities/counts, so loading it
    does not touch the review log or refit anything.
    """

    try:
        fitted = FittedGradeModel.from_dict(model)
    except InvalidScenario as exc:
        raise GradeModelArtifactInvalid(
            f"The stored grade model is invalid: {exc}"
        ) from exc
    return fitted, dict(disclosure)


__all__ = [
    "FittedObservationsModel",
    "fit_observations_artifact",
    "fitted_model_from_artifact",
]
