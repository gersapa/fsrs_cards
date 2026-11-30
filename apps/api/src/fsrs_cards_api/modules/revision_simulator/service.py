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
from typing import cast
from uuid import uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.exam_optimizer.revision import (
    RevisionRequestInvalid,
    available_workers,
    require_worker_count,
    validate_payload,
)
from fsrs_cards_api.infrastructure.exam_optimizer.revision_job import job_command
from fsrs_cards_api.infrastructure.revision_simulator.defaults import (
    build_default_request,
)

from .errors import (
    RevisionJobActive,
    RevisionJobNotFound,
    RevisionSimulationRequestInvalid,
    RevisionSimulatorUnavailable,
)
from .models import RevisionSimulationJob
from .schemas import (
    RevisionSimulationDefaultsOut,
    RevisionSimulationErrorOut,
    RevisionSimulationJobOut,
)

logger = logging.getLogger(__name__)

RESULT_TTL_SECONDS = 60 * 60
MAX_RETAINED_JOBS = 32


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
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._lock = threading.RLock()
        self._jobs: dict[str, RevisionSimulationJob] = {}

    def create(
        self,
        user_id: UserId,
        payload: dict[str, object],
        workers: int,
    ) -> str:
        try:
            validate_payload(payload)
            require_worker_count(workers)
            allowed, _ = available_workers()
            if workers not in allowed:
                raise RevisionRequestInvalid(
                    "Only one simulation worker is available in the desktop build."
                )
        except RevisionRequestInvalid as exc:
            raise RevisionSimulationRequestInvalid(str(exc)) from exc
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
            now = self._clock.now_utc()
            job = RevisionSimulationJob(
                job_id=uuid4().hex,
                user_id=user_id,
                workers=workers,
                created_at=now,
                updated_at=now,
            )
            self._jobs[job.job_id] = job
            try:
                process = self._start_process(payload, workers)
            except Exception as exc:  # noqa: BLE001 - surface one stable app error
                self._jobs.pop(job.job_id, None)
                logger.exception("Could not start a revision simulation process")
                raise RevisionSimulatorUnavailable(
                    "The simulation worker could not be started."
                ) from exc
            job.process = process
            job.status = "running"
            threading.Thread(
                target=self._read,
                args=(job,),
                name=f"revision-job-{job.job_id}",
                daemon=True,
            ).start()
            return job.job_id

    def get(self, user_id: UserId, job_id: str) -> RevisionSimulationJobOut:
        with self._lock:
            job = self._owned_job(user_id, job_id)
            self._prune()
            return self._out(job)

    def defaults(self, user_id: UserId) -> RevisionSimulationDefaultsOut:
        workers, default_workers = available_workers()
        return RevisionSimulationDefaultsOut(
            request=build_default_request(
                self._session_factory,
                user_id,
                self._clock.now_utc(),
            ),
            workers=list(workers),
            default_workers=default_workers,
        )

    @staticmethod
    def _start_process(
        payload: dict[str, object], workers: int
    ) -> subprocess.Popen[str]:
        process = subprocess.Popen(
            job_command(workers),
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

    def dispose(self) -> None:
        with self._lock:
            for job in self._jobs.values():
                self._stop(job)
            self._jobs.clear()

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
        if not isinstance(message, (list, tuple)) or not message:
            return
        kind = message[0]
        if kind == "progress" and len(message) == 4:
            job.phase = str(message[1])
            job.completed = int(cast(int, message[2]))
            job.total = int(cast(int, message[3]))
            job.updated_at = self._clock.now_utc()
            return
        if kind == "result" and len(message) == 2:
            payload = message[1]
            if isinstance(payload, dict):
                job.result = cast(dict[str, object], payload)
                job.status = "succeeded"
                job.phase = "complete"
                job.total = max(job.total, 1)
                job.completed = job.total
                job.updated_at = self._clock.now_utc()
            return
        if kind == "error" and len(message) == 3:
            self._fail(job, str(message[1]), str(message[2]))
            return

    def _fail(self, job: RevisionSimulationJob, code: str, message: str) -> None:
        job.status = "failed"
        job.phase = "failed"
        job.error_code = code
        job.error_message = message
        job.updated_at = self._clock.now_utc()

    def _finish(self, job: RevisionSimulationJob) -> None:
        job.finished_monotonic = time.monotonic()
        process = job.process
        if process is not None:
            if process.poll() is None:
                _terminate(process)
            if process.stdout is not None:
                try:
                    process.stdout.close()
                except OSError:
                    pass
            job.process = None

    def _stop(self, job: RevisionSimulationJob) -> None:
        process = job.process
        if process is not None:
            if process.poll() is None:
                _terminate(process)
            if process.stdout is not None:
                try:
                    process.stdout.close()
                except OSError:
                    pass
        job.process = None

    def _prune(self) -> None:
        cutoff = time.monotonic() - RESULT_TTL_SECONDS
        expired = [
            job_id
            for job_id, job in self._jobs.items()
            if job.finished_monotonic is not None
            and job.finished_monotonic < cutoff
        ]
        for job_id in expired:
            self._jobs.pop(job_id, None)
        if len(self._jobs) <= MAX_RETAINED_JOBS:
            return
        finished = sorted(
            (
                job
                for job in self._jobs.values()
                if job.finished_monotonic is not None
            ),
            key=lambda job: job.finished_monotonic or 0.0,
        )
        for job in finished[: max(0, len(self._jobs) - MAX_RETAINED_JOBS)]:
            self._jobs.pop(job.job_id, None)

    def _out(self, job: RevisionSimulationJob) -> RevisionSimulationJobOut:
        error = (
            RevisionSimulationErrorOut(
                code=job.error_code or "revision_simulation_failed",
                message=job.error_message or "The revision simulation failed.",
            )
            if job.status == "failed"
            else None
        )
        return RevisionSimulationJobOut(
            job_id=job.job_id,
            status=job.status,
            phase=job.phase,
            completed=job.completed,
            total=job.total,
            progress=job.progress,
            workers=job.workers,
            created_at=job.created_at,
            updated_at=job.updated_at,
            result=job.result,
            error=error,
        )


__all__ = ["RevisionSimulationService"]
