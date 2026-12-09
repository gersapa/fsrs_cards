"""In-process progress for a preset reschedule run.

The reschedule is one blocking request, like the container import: the panel
sends a progress id with the start request and polls this registry while the
request is in flight. Nothing here is persisted; entries live in the backend
process and expire after a short time.
"""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

PROGRESS_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

PHASES = frozenset({"running", "cancelling", "done", "cancelled", "stopped", "failed"})
OUTCOMES = ("postponed", "advanced", "unchanged", "skipped", "failed")


def valid_progress_id(progress_id: str) -> bool:
    return PROGRESS_ID_PATTERN.fullmatch(progress_id) is not None


@dataclass(frozen=True, slots=True)
class RescheduleProgressSnapshot:
    phase: str
    total: int
    processed: int
    postponed: int
    advanced: int
    unchanged: int
    skipped: int
    failed: int
    done: bool
    cancel_requested: bool
    message: str | None


@dataclass
class _Entry:
    user_id: UserId
    preset_id: UUID
    total: int
    phase: str = "running"
    processed: int = 0
    postponed: int = 0
    advanced: int = 0
    unchanged: int = 0
    skipped: int = 0
    failed: int = 0
    done: bool = False
    cancel_requested: bool = False
    message: str | None = None
    updated_at: float = 0.0


class PresetRescheduleRegistry:
    """Thread-safe, user-scoped registry with one active run per user."""

    def __init__(
        self,
        *,
        retain_seconds: float = 120.0,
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

    def active_for_user(self, user_id: UserId) -> str | None:
        now = self._clock()
        with self._lock:
            self._prune(now)
            for (entry_user, progress_id), entry in self._entries.items():
                if entry_user == str(user_id) and not entry.done:
                    return progress_id
            return None

    def begin(
        self,
        user_id: UserId,
        preset_id: UUID,
        progress_id: str,
        *,
        total: int,
    ) -> bool:
        if not valid_progress_id(progress_id):
            return False
        now = self._clock()
        with self._lock:
            self._prune(now)
            key = (str(user_id), progress_id)
            if key in self._entries:
                return False
            if any(
                entry_user == str(user_id) and not entry.done
                for (entry_user, _), entry in self._entries.items()
            ):
                return False
            self._entries[key] = _Entry(
                user_id=user_id,
                preset_id=preset_id,
                total=max(0, total),
                updated_at=now,
            )
            return True

    def record(self, user_id: UserId, progress_id: str, outcome: str) -> None:
        now = self._clock()
        with self._lock:
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None or entry.done:
                return
            entry.processed += 1
            if outcome in OUTCOMES:
                setattr(entry, outcome, getattr(entry, outcome) + 1)
            entry.updated_at = now

    def cancel_requested(self, user_id: UserId, progress_id: str) -> bool:
        with self._lock:
            entry = self._entries.get((str(user_id), progress_id))
            return bool(entry is not None and entry.cancel_requested)

    def request_cancel(
        self,
        user_id: UserId,
        preset_id: UUID,
        progress_id: str,
    ) -> RescheduleProgressSnapshot | None:
        now = self._clock()
        with self._lock:
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None or entry.preset_id != preset_id:
                return None
            if not entry.done:
                entry.cancel_requested = True
                entry.phase = "cancelling"
                entry.updated_at = now
            return _snapshot(entry)

    def finish(
        self,
        user_id: UserId,
        progress_id: str,
        *,
        phase: str,
        message: str | None = None,
    ) -> None:
        now = self._clock()
        with self._lock:
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None:
                return
            entry.phase = phase if phase in PHASES else "failed"
            entry.message = message
            entry.done = True
            entry.updated_at = now

    def snapshot(
        self,
        user_id: UserId,
        preset_id: UUID,
        progress_id: str,
    ) -> RescheduleProgressSnapshot | None:
        now = self._clock()
        with self._lock:
            self._prune(now)
            entry = self._entries.get((str(user_id), progress_id))
            if entry is None or entry.preset_id != preset_id:
                return None
            return _snapshot(entry)

    def _prune(self, now: float) -> None:
        stale = [
            key
            for key, entry in self._entries.items()
            if (entry.done and now - entry.updated_at > self._retain_seconds)
            or (not entry.done and now - entry.updated_at > self._stale_seconds)
        ]
        for key in stale:
            del self._entries[key]
        while len(self._entries) > self._max_entries:
            oldest = min(
                self._entries,
                key=lambda key: self._entries[key].updated_at,
            )
            del self._entries[oldest]


def _snapshot(entry: _Entry) -> RescheduleProgressSnapshot:
    return RescheduleProgressSnapshot(
        phase=entry.phase,
        total=entry.total,
        processed=entry.processed,
        postponed=entry.postponed,
        advanced=entry.advanced,
        unchanged=entry.unchanged,
        skipped=entry.skipped,
        failed=entry.failed,
        done=entry.done,
        cancel_requested=entry.cancel_requested,
        message=entry.message,
    )
