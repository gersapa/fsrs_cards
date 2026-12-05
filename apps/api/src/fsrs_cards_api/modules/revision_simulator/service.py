"""Application service for in-memory revision simulation jobs.

The registry lives in the API process, so it assumes one API worker (the
desktop sidecar) or a single-worker hosted deployment. A finished job is kept
for a short TTL; a result the user wants to keep is exported from the page.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import threading
import time
from datetime import datetime
from typing import Any, cast
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.repositories import (
    SqlRevisionSimulationDefaultsRepository,
)
from fsrs_cards_api.infrastructure.exam_optimizer.config import normalize_config
from fsrs_cards_api.infrastructure.exam_optimizer.defaults import (
    DEFAULT_SCORING_WORKERS,
    SCORING_WORKERS,
    build_defaults,
)
from fsrs_cards_api.infrastructure.exam_optimizer.errors import RevisionRequestInvalid
from fsrs_cards_api.infrastructure.exam_optimizer.limits import (
    MAX_RETAINED_JOBS,
    RESULT_TTL_SECONDS,
)
from fsrs_cards_api.infrastructure.exam_optimizer.worker import job_command

from .errors import (
    RevisionJobActive,
    RevisionJobNotFound,
    RevisionSimulationRequestInvalid,
    RevisionSimulatorUnavailable,
)
from .models import (
    SAVED_DEFAULT_SCHEMA_VERSION,
    RevisionSimulationJob,
    SimulatorSource,
)
from .schemas import (
    RevisionSimulationDefaultsOut,
    RevisionSimulationErrorOut,
    RevisionSimulationJobOut,
    RevisionSimulationOverallOut,
    RevisionSimulationStageOut,
    RevisionSimulationStageProgressOut,
    StageState,
)

logger = logging.getLogger(__name__)


def _terminate(process: subprocess.Popen[str]) -> None:
    """Stop a job process and, on Windows, any pool workers it started."""
    if process.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(process.pid)],
            capture_output=True,
            check=False,
        )
    else:
        process.terminate()
    try:
        process.wait(timeout=2)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=2)


class RevisionSimulationService:
    """Creates, tracks, and tears down revision simulation job processes."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
        database_url: str,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._database_url = database_url
        self._lock = threading.RLock()
        self._jobs: dict[str, RevisionSimulationJob] = {}

    def create(
        self,
        user_id: UserId,
        source: str,
        request: dict[str, Any],
        workers: int,
    ) -> str:
        now = self._clock.now_utc()
        self._normalize_request(request, source, now)
        if workers not in SCORING_WORKERS:
            raise RevisionSimulationRequestInvalid(
                "Choose one of the available scoring worker counts."
            )
        with self._lock:
            self._prune()
            active = next(
                (
                    job
                    for job in self._jobs.values()
                    if job.user_id == user_id and job.is_active
                ),
                None,
            )
            if active is not None:
                raise RevisionJobActive(active.job_id)
            job = RevisionSimulationJob(
                job_id=uuid4().hex,
                user_id=user_id,
                source=source,
                workers=workers,
                created_at=now,
                updated_at=now,
            )
            self._jobs[job.job_id] = job
            try:
                process = self._start_process(
                    {
                        "database_url": self._database_url,
                        "user_id": str(user_id),
                        "source": source,
                        "request": request,
                        "workers": workers,
                        "observed_at": now.isoformat(),
                    }
                )
            except Exception as exc:  # noqa: BLE001 - surface one stable app error
                self._jobs.pop(job.job_id, None)
                logger.exception("Could not start a revision simulation process")
                raise RevisionSimulatorUnavailable(
                    "The simulation worker could not be started."
                ) from exc
            job.process = process
            job.status = "running"
            thread = threading.Thread(
                target=self._read,
                args=(job,),
                name=f"revision-job-{job.job_id}",
                daemon=True,
            )
            job.thread = thread
            thread.start()
            return job.job_id

    def get(self, user_id: UserId, job_id: str) -> RevisionSimulationJobOut:
        with self._lock:
            job = self._owned_job(user_id, job_id)
            self._prune()
            return self._out(job)

    def cancel(
        self, user_id: UserId, job_id: str
    ) -> RevisionSimulationJobOut:
        """Request cancellation; a terminal job is returned unchanged.

        The worker has no cooperative stop signal, so this marks the job
        cancelled before terminating the process. ``_read`` then sees an
        inactive job and cannot overwrite the status with a failure.
        """
        with self._lock:
            job = self._owned_job(user_id, job_id)
            if job.is_active:
                job.cancel_requested = True
                job.status = "cancelled"
                job.phase = "Cancelled"
                job.message = "Simulation cancelled"
                job.updated_at = self._clock.now_utc()
                if job.finished_monotonic is None:
                    job.finished_monotonic = time.monotonic()
                process = job.process
                if process is not None:
                    _terminate(process)
            return self._out(job)

    def defaults(self, user_id: UserId) -> RevisionSimulationDefaultsOut:
        observed_at = self._clock.now_utc()
        user = UUID(str(user_id))
        with self._session_factory() as session:
            saved = SqlRevisionSimulationDefaultsRepository(session).list_for_user(
                user_id
            )
            document = build_defaults(
                session, user, observed_at, saved=saved
            )
        return RevisionSimulationDefaultsOut.model_validate(document)

    def save_default(
        self,
        user_id: UserId,
        source: SimulatorSource,
        request: dict[str, Any],
    ) -> RevisionSimulationDefaultsOut:
        observed_at = self._clock.now_utc()
        normalized = self._normalize_request(request, source, observed_at)
        with self._session_factory() as session:
            SqlRevisionSimulationDefaultsRepository(session).upsert_for_user(
                user_id,
                source,
                normalized,
                config_schema_version=SAVED_DEFAULT_SCHEMA_VERSION,
                updated_at=observed_at,
            )
            session.commit()
        return self.defaults(user_id)

    def clear_default(
        self,
        user_id: UserId,
        source: SimulatorSource,
    ) -> RevisionSimulationDefaultsOut:
        with self._session_factory() as session:
            SqlRevisionSimulationDefaultsRepository(session).delete_for_user(
                user_id, source
            )
            session.commit()
        return self.defaults(user_id)

    @staticmethod
    def _normalize_request(
        request: dict[str, Any],
        source: str,
        observed_at: datetime,
    ) -> dict[str, Any]:
        try:
            return normalize_config(
                request, source=source, observed_at=observed_at
            )
        except (RevisionRequestInvalid, ValueError, TypeError) as exc:
            raise RevisionSimulationRequestInvalid(str(exc)) from exc

    def dispose(self) -> None:
        with self._lock:
            for job in self._jobs.values():
                self._stop(job)
            self._jobs.clear()

    @staticmethod
    def _start_process(payload: dict[str, Any]) -> subprocess.Popen[str]:
        process = subprocess.Popen(
            job_command(),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            bufsize=1,
            close_fds=True,
        )
        if process.stdin is None or process.stdout is None:
            _terminate(process)
            raise RuntimeError("The simulation worker has no standard streams.")
        try:
            process.stdin.write(json.dumps(payload))
            process.stdin.close()
        except OSError:
            _terminate(process)
            raise
        return process

    def _owned_job(self, user_id: UserId, job_id: str) -> RevisionSimulationJob:
        job = self._jobs.get(job_id)
        if job is None or job.user_id != user_id:
            raise RevisionJobNotFound(job_id)
        return job

    def _read(self, job: RevisionSimulationJob) -> None:
        """Consume the worker's JSON lines until it exits."""
        process = job.process
        if process is None or process.stdout is None:
            return
        try:
            for line in process.stdout:
                text = line.strip()
                if not text:
                    continue
                try:
                    message = json.loads(text)
                except json.JSONDecodeError:
                    continue
                with self._lock:
                    if not job.is_active:
                        break
                    self._apply(job, message)
                    if not job.is_active:
                        break
            with self._lock:
                if job.is_active:
                    self._fail(
                        job,
                        "revision_simulation_failed",
                        "The simulation worker exited before returning a result.",
                    )
        except (OSError, ValueError):
            with self._lock:
                if job.is_active:
                    self._fail(
                        job,
                        "revision_simulation_failed",
                        "The simulation worker stopped before returning a result.",
                    )
        finally:
            with self._lock:
                self._finish(job)

    def _apply(self, job: RevisionSimulationJob, message: object) -> None:
        if not isinstance(message, dict):
            return
        if not job.is_active:
            return
        kind = message.get("type")
        if kind == "stage_plan":
            stages = message.get("stages")
            if not isinstance(stages, list) or job.stage_plan:
                return
            plan: list[dict[str, Any]] = [
                dict(item) for item in stages if isinstance(item, dict)
            ]
            if not plan:
                return
            job.stage_plan = plan
            job.stage_count = len(plan)
            job.mode = str(message.get("mode", job.mode))
            job.weight_source = str(
                message.get("weight_source", job.weight_source)
            )
            job.updated_at = self._clock.now_utc()
            return
        if kind == "progress":
            phase = str(message.get("phase", job.phase))
            job.phase = phase
            if type(message.get("completed")) is int:
                job.completed = cast(int, message["completed"])
            if type(message.get("total")) is int:
                job.total = cast(int, message["total"])
            if isinstance(message.get("unit"), str):
                job.unit = cast(str, message["unit"])
            if type(message.get("current_done")) is int:
                job.current_done = cast(int, message["current_done"])
            if type(message.get("current_total")) is int:
                job.current_total = cast(int, message["current_total"])
            stage = message.get("stage")
            if isinstance(stage, dict):
                if isinstance(stage.get("id"), str):
                    job.stage_id = cast(str, stage["id"])
                if isinstance(stage.get("label"), str):
                    job.stage_label = cast(str, stage["label"])
                if type(stage.get("index")) is int:
                    job.stage_index = cast(int, stage["index"])
                if type(stage.get("count")) is int:
                    job.stage_count = cast(int, stage["count"])
            job.message = (
                cast(str, message["message"])
                if isinstance(message.get("message"), str)
                else phase
            )
            job.updated_at = self._clock.now_utc()
            return
        if kind == "result":
            payload = message.get("result")
            if isinstance(payload, dict):
                job.result = cast(dict[str, Any], payload)
                job.status = "succeeded"
                job.phase = "Complete"
                job.stage_index = job.stage_count
                job.total = max(job.total, 1)
                job.completed = job.total
                job.message = "Simulation complete"
                job.updated_at = self._clock.now_utc()
            return
        if kind == "error":
            self._fail(
                job,
                str(message.get("code") or "revision_simulation_failed"),
                str(message.get("message") or "The simulation failed."),
            )

    def _fail(self, job: RevisionSimulationJob, code: str, message: str) -> None:
        if not job.is_active:
            return
        job.status = "failed"
        job.phase = "Failed"
        job.error_code = code
        job.error_message = message
        job.updated_at = self._clock.now_utc()

    def _finish(self, job: RevisionSimulationJob) -> None:
        if job.finished_monotonic is None:
            job.finished_monotonic = time.monotonic()
        process = job.process
        if process is not None:
            _terminate(process)

    def _stop(self, job: RevisionSimulationJob) -> None:
        process = job.process
        if process is not None:
            _terminate(process)

    def _prune(self) -> None:
        cutoff = time.monotonic() - RESULT_TTL_SECONDS
        stale = [
            job_id
            for job_id, job in self._jobs.items()
            if not job.is_active
            and job.finished_monotonic is not None
            and job.finished_monotonic < cutoff
        ]
        for job_id in stale:
            self._jobs.pop(job_id, None)
        finished = sorted(
            (
                job
                for job in self._jobs.values()
                if not job.is_active and job.finished_monotonic is not None
            ),
            key=lambda job: cast(float, job.finished_monotonic),
        )
        while len(self._jobs) > MAX_RETAINED_JOBS and finished:
            self._jobs.pop(finished.pop(0).job_id, None)

    @staticmethod
    def _stage_state(job: RevisionSimulationJob, index: int) -> StageState:
        if job.status == "succeeded":
            return "done"
        if index < job.stage_index:
            return "done"
        if index == job.stage_index:
            if job.status == "failed":
                return "error"
            if job.status == "cancelled":
                return "cancelled"
            return "active"
        return "pending"

    def _out(self, job: RevisionSimulationJob) -> RevisionSimulationJobOut:
        error = None
        if job.error_code is not None:
            error = RevisionSimulationErrorOut(
                code=job.error_code,
                message=job.error_message or "The simulation failed.",
            )
        stage_progress = (job.completed / job.total) if job.total else None
        stages: list[RevisionSimulationStageOut] = []
        for item in job.stage_plan:
            raw_index = item.get("index")
            if type(raw_index) is not int:
                continue
            index = raw_index
            state = self._stage_state(job, index)
            weight = item.get("weight")
            progress = (
                1.0
                if state == "done"
                else stage_progress
                if state in ("active", "error", "cancelled")
                and index == job.stage_index
                else None
            )
            stages.append(
                RevisionSimulationStageOut(
                    id=str(item.get("id", f"stage:{index}")),
                    label=str(item.get("label", f"Stage {index}")),
                    index=index,
                    count=job.stage_count,
                    state=state,
                    weight=(
                        float(weight)
                        if isinstance(weight, (int, float))
                        and not isinstance(weight, bool)
                        else None
                    ),
                    progress=progress,
                )
            )
        active_stage = next(
            (stage for stage in stages if stage.index == job.stage_index),
            None,
        )
        stage = RevisionSimulationStageProgressOut(
            id=job.stage_id
            or (active_stage.id if active_stage is not None else "prepare"),
            label=job.stage_label
            or (active_stage.label if active_stage is not None else "Preparing"),
            detail=job.phase,
            index=job.stage_index,
            count=job.stage_count,
            unit=job.unit,
            completed=job.completed,
            total=job.total,
            progress=stage_progress,
            current_done=job.current_done,
            current_total=job.current_total,
        )
        overall: RevisionSimulationOverallOut | None = None
        if job.stage_count > 0:
            completed_stages = (
                job.stage_count
                if job.status == "succeeded"
                else max(0, job.stage_index - 1)
            )
            overall = RevisionSimulationOverallOut(
                completed_stages=completed_stages,
                total_stages=job.stage_count,
                progress=completed_stages / job.stage_count,
            )
        return RevisionSimulationJobOut(
            job_id=job.job_id,
            status=job.status,
            phase=job.phase,
            completed=job.completed,
            total=job.total,
            progress=stage_progress,
            message=job.message,
            workers=job.workers,
            source=job.source,
            created_at=job.created_at,
            updated_at=job.updated_at,
            stages=stages,
            stage=stage,
            overall=overall,
            cancel_requested=job.cancel_requested,
            result=job.result,
            error=error,
        )


__all__ = ["DEFAULT_SCORING_WORKERS", "RevisionSimulationService"]
