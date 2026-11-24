"""Typed failures for the read-only exam-optimizer adapter."""

from __future__ import annotations


class ExamOptimizerError(Exception):
    """Base error for snapshot and scenario construction."""


class SnapshotUnavailable(ExamOptimizerError):
    """The app data cannot produce a valid optimizer snapshot."""


class ScenarioInvalid(ExamOptimizerError):
    """The requested exam scenario is not valid."""


class GradeModelArtifactInvalid(ExamOptimizerError):
    """The calibration export or stored grade model cannot be used."""


class GradeModelUnavailable(ExamOptimizerError):
    """The optimizer could not fit a personalized model from the export."""

    def __init__(self, message: str, *, warnings: tuple[str, ...] = ()) -> None:
        super().__init__(message)
        self.warnings = tuple(warnings)
