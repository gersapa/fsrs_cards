"""In-process fixed-window rate limiting for auth endpoints.

This protects a single API process. Deployments with multiple workers or
replicas need a shared store or proxy-level limits.
"""

from __future__ import annotations

import math
import threading
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from fsrs_core.kernel.clock import Clock

_PRUNE_THRESHOLD = 10_000


@dataclass(frozen=True)
class RateLimitPolicy:
    max_attempts: int
    window_seconds: int


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    retry_after_seconds: int = 0


@dataclass
class _Window:
    start: datetime
    count: int
    window_seconds: int


class FixedWindowRateLimiter:
    def __init__(self, clock: Clock) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._windows: dict[str, _Window] = {}

    def consume(
        self,
        keys: Sequence[str],
        policy: RateLimitPolicy,
    ) -> RateLimitResult:
        now = self._clock.now_utc()
        with self._lock:
            retry_after = 0
            for key in keys:
                window = self._windows.get(key)
                elapsed = (
                    (now - window.start).total_seconds() if window is not None else None
                )
                if (
                    window is None
                    or elapsed is None
                    or elapsed >= policy.window_seconds
                ):
                    self._windows[key] = _Window(
                        start=now,
                        count=0,
                        window_seconds=policy.window_seconds,
                    )
                    continue
                if window.count >= policy.max_attempts:
                    retry_after = max(
                        retry_after,
                        max(1, math.ceil(policy.window_seconds - elapsed)),
                    )

            if retry_after:
                return RateLimitResult(allowed=False, retry_after_seconds=retry_after)

            for key in keys:
                self._windows[key].count += 1
            self._prune(now)
            return RateLimitResult(allowed=True)

    def reset(self) -> None:
        with self._lock:
            self._windows.clear()

    def _prune(self, now: datetime) -> None:
        if len(self._windows) < _PRUNE_THRESHOLD:
            return
        expired = [
            key
            for key, window in self._windows.items()
            if (now - window.start).total_seconds() >= window.window_seconds
        ]
        for key in expired:
            del self._windows[key]
