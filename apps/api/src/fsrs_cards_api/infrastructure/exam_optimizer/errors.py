"""Typed failures for the read-only exam-optimizer adapter."""

from __future__ import annotations


class ExamOptimizerError(Exception):
    """Base error for snapshot and scenario construction."""


class SnapshotUnavailable(ExamOptimizerError):
    """The app data cannot produce a valid optimizer snapshot."""


class ScenarioInvalid(ExamOptimizerError):
    """The requested exam scenario is not valid."""
