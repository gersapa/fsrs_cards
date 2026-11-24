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


__all__ = [
    "select_grade_model_for_observations",
    "select_grade_model_for_user",
]
