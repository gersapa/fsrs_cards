"""Errors for the Revision Simulator API."""

from __future__ import annotations


class RevisionSimulatorError(Exception):
    """Base error for revision simulator jobs."""


class RevisionJobNotFound(RevisionSimulatorError):
    def __init__(self, job_id: str) -> None:
        super().__init__(f"Revision simulation {job_id} was not found.")
        self.job_id = job_id


class RevisionJobActive(RevisionSimulatorError):
    def __init__(self, job_id: str) -> None:
        super().__init__("Another revision simulation is already running.")
        self.job_id = job_id


class RevisionSimulationRequestInvalid(RevisionSimulatorError):
    """The submitted request failed app or library validation."""


class RevisionSimulatorUnavailable(RevisionSimulatorError):
    """The job process could not be started."""


__all__ = [
    "RevisionJobActive",
    "RevisionJobNotFound",
    "RevisionSimulationRequestInvalid",
    "RevisionSimulatorError",
    "RevisionSimulatorUnavailable",
]
