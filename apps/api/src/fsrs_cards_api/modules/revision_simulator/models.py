"""In-memory job records for the Revision Simulator."""

from __future__ import annotations

import subprocess
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

JobStatus = Literal["queued", "running", "succeeded", "failed", "cancelled"]
SimulatorSource = Literal["profile", "synthetic"]

SAVED_DEFAULT_SCHEMA_VERSION = 1


@dataclass(frozen=True, slots=True)
class SavedRevisionSimulationDefault:
    source: SimulatorSource
    config_schema_version: int
    config: dict[str, Any]
    updated_at: datetime


@dataclass
class RevisionSimulationJob:
    job_id: str
    user_id: UUID
    source: str
    workers: int
    created_at: datetime
    updated_at: datetime
    status: JobStatus = "queued"
    phase: str = "Queued"
    completed: int = 0
    total: int = 0
    message: str = "Preparing the simulation"
    stage_plan: list[dict[str, Any]] = field(default_factory=list)
    stage_id: str | None = None
    stage_label: str | None = None
    stage_index: int = 0
    stage_count: int = 0
    unit: str | None = None
    current_done: int = 0
    current_total: int = 0
    mode: str = "forward"
    weight_source: str = "equal"
    cancel_requested: bool = False
    result: dict[str, Any] | None = None
    error_code: str | None = None
    error_message: str | None = None
    process: subprocess.Popen[str] | None = None
    thread: threading.Thread | None = None
    finished_monotonic: float | None = None

    @property
    def is_active(self) -> bool:
        return self.status in ("queued", "running")


__all__ = [
    "JobStatus",
    "SAVED_DEFAULT_SCHEMA_VERSION",
    "RevisionSimulationJob",
    "SavedRevisionSimulationDefault",
    "SimulatorSource",
]
