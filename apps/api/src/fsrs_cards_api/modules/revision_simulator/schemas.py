"""Pydantic schemas for the Revision Simulator API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel


class RevisionSimulationAcceptedOut(BaseModel):
    job_id: str


class RevisionSimulationErrorOut(BaseModel):
    code: str
    message: str


class RevisionSimulationJobOut(BaseModel):
    job_id: str
    status: Literal["queued", "running", "succeeded", "failed"]
    phase: str
    completed: int
    total: int
    progress: float | None
    workers: int
    created_at: datetime
    updated_at: datetime
    result: dict[str, Any] | None = None
    error: RevisionSimulationErrorOut | None = None


class RevisionSimulationDefaultsOut(BaseModel):
    request: dict[str, Any]
    workers: list[int]
    default_workers: int


__all__ = [
    "RevisionSimulationAcceptedOut",
    "RevisionSimulationDefaultsOut",
    "RevisionSimulationErrorOut",
    "RevisionSimulationJobOut",
]
