"""Pydantic schemas for the Revision Simulator API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from fsrs_cards_api.modules.revision_simulator.models import JobStatus


class RevisionSimulationCreate(BaseModel):
    source: Literal["profile", "synthetic"] = "synthetic"
    request: dict[str, Any]
    workers: int = Field(default=8, ge=1)


class RevisionSimulationAcceptedOut(BaseModel):
    job_id: str


class RevisionSimulationErrorOut(BaseModel):
    code: str
    message: str


class RevisionSimulationJobOut(BaseModel):
    job_id: str
    status: JobStatus
    phase: str
    completed: int
    total: int
    progress: float | None
    message: str
    workers: int
    source: str
    created_at: datetime
    updated_at: datetime
    result: dict[str, Any] | None = None
    error: RevisionSimulationErrorOut | None = None


class RevisionSimulationDefaultSave(BaseModel):
    request: dict[str, Any]


class RevisionSimulationSavedSourceOut(BaseModel):
    configured: bool
    applied: bool
    updated_at: str | None


class RevisionSimulationSavedOut(BaseModel):
    profile: RevisionSimulationSavedSourceOut
    synthetic: RevisionSimulationSavedSourceOut


class RevisionSimulationDefaultsOut(BaseModel):
    schema_version: int
    provenance: str
    settings: dict[str, Any]
    default: dict[str, Any]
    default_scenario: dict[str, Any]
    choices: dict[str, list[Any]]
    synthetic: dict[str, Any]
    profile: dict[str, Any]
    profile_available: bool
    profile_notice: str | None
    profile_summary: dict[str, Any] | None
    scoring_workers: list[int]
    default_scoring_workers: int
    source: Literal["profile", "synthetic"]
    observed_at: str
    saved: RevisionSimulationSavedOut
    saved_notice: str | None


__all__ = [
    "RevisionSimulationAcceptedOut",
    "RevisionSimulationCreate",
    "RevisionSimulationDefaultSave",
    "RevisionSimulationDefaultsOut",
    "RevisionSimulationErrorOut",
    "RevisionSimulationJobOut",
    "RevisionSimulationSavedOut",
    "RevisionSimulationSavedSourceOut",
]
