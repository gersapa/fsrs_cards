"""Resource limits for one revision simulation job."""

from __future__ import annotations

MAX_RESULT_BYTES = 32 * 1024 * 1024
JOB_TIMEOUT_SECONDS = 30 * 60
MAX_MANUAL_GRID = 64
MAX_MESSAGE_CHARS = 500
MAX_RETAINED_JOBS = 32
RESULT_TTL_SECONDS = 60 * 60

__all__ = [
    "JOB_TIMEOUT_SECONDS",
    "MAX_MANUAL_GRID",
    "MAX_MESSAGE_CHARS",
    "MAX_RETAINED_JOBS",
    "MAX_RESULT_BYTES",
    "RESULT_TTL_SECONDS",
]
