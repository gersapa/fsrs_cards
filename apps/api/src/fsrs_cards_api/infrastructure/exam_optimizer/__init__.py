"""Read-only integration with ``fsrs_exam_optimizer``.

Only this package may import the optimizer library. The current surface is the
synthetic revision simulator; the former real-library exam planner adapter was
removed with the Exam planner.
"""

from __future__ import annotations

from .revision import (
    ALLOWED_WORKERS,
    DEFAULT_WORKERS,
    ProgressCallback,
    RevisionRequestInvalid,
    generic_preset,
    require_worker_count,
    run_revision_request,
    validate_payload,
)

__all__ = [
    "ALLOWED_WORKERS",
    "DEFAULT_WORKERS",
    "ProgressCallback",
    "RevisionRequestInvalid",
    "generic_preset",
    "require_worker_count",
    "run_revision_request",
    "validate_payload",
]
