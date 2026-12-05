"""In-process progress for the specialized container import.

The import is one blocking request. The panel sends an optional progress id with
the upload and polls this registry while the request is in flight, so a large
container can show records processed instead of going silent. Nothing here is
persisted: entries live in the backend process and expire after a short time.
"""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from fsrs_core.kernel.ids import UserId

_PROGRESS_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

_PHASES = frozenset(
    {"reading", "media", "notes", "writing", "done", "cancelled", "failed"}
)

StageTable = tuple[tuple[str, str, bool], ...]


def valid_progress_id(progress_id: str) -> bool:
    return _PROGRESS_ID.fullmatch(progress_id) is not None


class ProgressReporter(Protocol):
    """What the import pipeline can report while it runs."""

    def phase(
        self,
        name: str,
        *,
        total: int | None = None,
        processed: int | None = None,
    ) -> None: ...

    def advance(
        self,
        processed: int,
        current: str | None = None,
        *,
        overall: int | None = None,
    ) -> None: ...

    def finish(self) -> None: ...

    def fail(self, message: str) -> None: ...

    @property
    def cancelled(self) -> bool: ...


@dataclass(frozen=True, slots=True)
class ProgressSnapshot:
    phase: str = "reading"
    processed: int = 0
    total: int = 0
    current: str | None = None
    done: bool = False
    cancelled: bool = False
    message: str | None = None
    stage: str | None = None
    stage_index: int = 0
    stage_count: int = 0
    unit: str | None = None
    overall_processed: int = 0
    overall_unit: Literal["records"] = "records"


@dataclass
class _Entry:
    user_id: UserId
    phase: str = "reading"
    processed: int = 0
    total: int = 0
    current: str | None = None
    done: bool = False
    cancel_requested: bool = False
    message: str | None = None
    stage: str | None = None
    stage_index: int = 0
    stage_count: int = 0
    unit: str | None = None
    overall_processed: int = 0
    overall_unit: Literal["records"] = "records"
    stages: StageTable | None = None
    track_overall: bool = False
    updated_at: float = 0.0


class ImportProgressRegistry:
    """Thread-safe, user-scoped registry of active import progress."""

    def __init__(
        self,
        *,
        retain_seconds: float = 60.0,
        stale_seconds: float = 3600.0,
        max_entries: int = 64,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._entries: dict[tuple[str, str], _Entry] = {}
        self._lock = threading.Lock()
        self._retain_seconds = retain_seconds
        self._stale_seconds = stale_seconds
        self._max_entries = max_entries
        self._clock = clock

    def begin(
        self,
        user_id: UserId,
        progress_id: str,
        *,
        stages: StageTable | None = None,
    ) -> ProgressReporter | None:
        if not valid_progress_id(progress_id):
            return None
        now = self._clock()
        with self._lock:
            entry = _Entry(
                user_id=user_id,
                updated_at=now,
                stages=stages,
                stage_count=len(stages) if stages is not None else 0,
            )
            self._entries[(str(user_id), progress_id)] = entry
            self._prune(now)
        return _Reporter(self, entry)

    def snapshot(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot | None:
        now = self._clock()
        with self._lock:
            self._prune(now)
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None:
                return None
            return self._snapshot(entry)

    def cancel(self, user_id: UserId, progress_id: str) -> ProgressSnapshot | None:
        now = self._clock()
        with self._lock:
            self._prune(now)
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None:
                return None
            if not entry.done:
                entry.cancel_requested = True
                entry.updated_at = now
            return self._snapshot(entry)

    @staticmethod
    def _snapshot(entry: _Entry) -> ProgressSnapshot:
        return ProgressSnapshot(
            phase=entry.phase,
            processed=entry.processed,
            total=entry.total,
            current=entry.current,
            done=entry.done,
            cancelled=entry.done and entry.cancel_requested,
            message=entry.message,
            stage=entry.stage,
            stage_index=entry.stage_index,
            stage_count=entry.stage_count,
            unit=entry.unit,
            overall_processed=entry.overall_processed,
            overall_unit=entry.overall_unit,
        )

    def _prune(self, now: float) -> None:
        stale = [
            key
            for key, entry in self._entries.items()
            if now - entry.updated_at > self._stale_seconds
            or (entry.done and now - entry.updated_at > self._retain_seconds)
        ]
        for key in stale:
            del self._entries[key]
        finished = sorted(
            (entry.updated_at, key)
            for key, entry in self._entries.items()
            if entry.done
        )
        while finished and len(self._entries) > self._max_entries:
            _, key = finished.pop(0)
            self._entries.pop(key, None)


class _Reporter:
    def __init__(self, registry: ImportProgressRegistry, entry: _Entry) -> None:
        self._registry = registry
        self._entry = entry

    def phase(
        self,
        name: str,
        *,
        total: int | None = None,
        processed: int | None = None,
    ) -> None:
        if name not in _PHASES:
            return
        with self._registry._lock:
            self._entry.phase = name
            stages = self._entry.stages
            if stages is not None:
                for index, (stage_name, unit, tracks) in enumerate(stages, 1):
                    if stage_name == name:
                        self._entry.stage = stage_name
                        self._entry.stage_index = index
                        self._entry.stage_count = len(stages)
                        self._entry.unit = unit
                        self._entry.track_overall = tracks
                        break
                else:
                    if name == "done":
                        self._entry.stage_index = len(stages)
            if total is not None:
                self._entry.total = max(0, total)
            if processed is not None:
                self._entry.processed = max(0, processed)
            self._entry.updated_at = self._registry._clock()

    def advance(
        self,
        processed: int,
        current: str | None = None,
        *,
        overall: int | None = None,
    ) -> None:
        with self._registry._lock:
            self._entry.processed = max(0, processed)
            if current is not None:
                self._entry.current = current
            if overall is not None:
                self._entry.overall_processed = max(
                    self._entry.overall_processed, max(0, overall)
                )
            elif self._entry.track_overall and self._entry.unit == "records":
                self._entry.overall_processed = max(
                    self._entry.overall_processed, self._entry.processed
                )
            self._entry.updated_at = self._registry._clock()

    def finish(self) -> None:
        with self._registry._lock:
            if self._entry.cancel_requested:
                self._entry.phase = "cancelled"
            else:
                self._entry.phase = "done"
                self._entry.processed = self._entry.total
                if self._entry.track_overall and self._entry.unit == "records":
                    self._entry.overall_processed = max(
                        self._entry.overall_processed, self._entry.processed
                    )
                if self._entry.stages is not None:
                    self._entry.stage_index = len(self._entry.stages)
            self._entry.done = True
            self._entry.updated_at = self._registry._clock()

    def fail(self, message: str) -> None:
        with self._registry._lock:
            self._entry.phase = "failed"
            self._entry.message = message
            self._entry.done = True
            self._entry.updated_at = self._registry._clock()

    @property
    def cancelled(self) -> bool:
        with self._registry._lock:
            return self._entry.cancel_requested
