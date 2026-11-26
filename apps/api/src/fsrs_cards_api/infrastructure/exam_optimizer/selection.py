"""Explicit fallback-versus-personalized grade-model selection.

The optimizer's generic ``ProfileGradeModel`` is the default for every plan and
comparison. A personalized fit is built only when the caller opts in, and the
selection's disclosure travels back to the API so the planner can show whether
the generic preset or the experimental personalized model is in use.

The library owns the thresholds and the warnings; this adapter only reads the
app's review history, forwards the explicit flag, and returns the selection.
"""

from __future__ import annotations

from collections.abc import Sequence

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    CalibrationLabel,
    GradeModelSelection,
    ReviewObservation,
    select_grade_model,
)
from sqlalchemy.orm import Session, sessionmaker

from .observations import read_observations


def select_grade_model_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    personalized_opt_in: bool = False,
) -> GradeModelSelection:
    """Read this user's reset-safe history and select the planning model."""
    if not personalized_opt_in:
        # The generic fallback does not depend on observations; skip the
        # full-history read when the learner has not opted in.
        return select_grade_model_for_observations(())
    readiness = read_observations(session_factory, user_id)
    return select_grade_model_for_observations(
        readiness.observations,
        personalized_opt_in=personalized_opt_in,
    )


def select_grade_model_for_observations(
    observations: Sequence[ReviewObservation],
    *,
    personalized_opt_in: bool = False,
) -> GradeModelSelection:
    """Select the model from an already-read observation sequence."""

    return select_grade_model(
        observations,
        personalized_opt_in=personalized_opt_in,
    )


def grade_model_disclosure(selection: GradeModelSelection) -> dict[str, object]:
    """Flatten the selection into the app's disclosure and provenance record.

    The library's ``to_dict`` nests calibration provenance under ``report`` for
    a fitted model and omits it for the generic preset. Plans persist and
    display one flat record, so promote ``source``/``artifact_hash``/``label``
    at the top level without changing anything else. A fallback selection is
    labelled ``fallback`` and names the fallback source rather than claiming a
    calibration report it does not have.
    """

    payload = selection.to_dict()
    report = payload.get("report")
    if isinstance(report, dict):
        payload["source"] = report.get("source")
        payload["artifact_hash"] = report.get("artifact_hash")
        payload["label"] = report.get("label")
    else:
        model_label = getattr(selection.model, "label", None)
        payload["source"] = "fallback"
        payload["artifact_hash"] = None
        payload["label"] = (
            model_label.value
            if isinstance(model_label, CalibrationLabel)
            else None
        )
    return payload


__all__ = [
    "grade_model_disclosure",
    "select_grade_model_for_observations",
    "select_grade_model_for_user",
]
