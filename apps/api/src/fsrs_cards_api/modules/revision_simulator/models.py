"""In-memory revision simulator jobs, exposed through the app context."""

from __future__ import annotations

import subprocess
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from fsrs_core.kernel.ids import UserId

JobStatus = Literal["queued", "running", "succeeded", "failed"]


@dataclass
class RevisionSimulationJob:
    """One in-memory simulation run owned by a user."""

    job_id: str
    user_id: UserId
    workers: int
    created_at: datetime
    updated_at: datetime
    status: JobStatus = "queued"
    phase: str = "preparing"
    completed: int = 0
    total: int = 0
    result: dict[str, object] | None = None
    error_code: str | None = None
    error_message: str | None = None
    process: subprocess.Popen[str] | None = None
    finished_monotonic: float | None = None

    @property
    def progress(self) -> float | None:
        if self.total <= 0:
            return None
        return min(1.0, max(0.0, self.completed / self.total))

    @property
    def is_active(self) -> bool:
        return self.status in ("queued", "running")


__all__ = ["JobStatus", "RevisionSimulationJob"]
