"""Sanitized errors and JSON normalization for the simulator worker."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import asdict, is_dataclass
from datetime import date, datetime
from typing import Any
from uuid import UUID

from fsrs_cards_api.infrastructure.exam_optimizer.limits import MAX_MESSAGE_CHARS


class RevisionRequestInvalid(ValueError):
    """The request failed validation before the planner ran."""


class RevisionResultTooLarge(ValueError):
    """The serialized result exceeds the job transport limit."""


def message_text(exc: BaseException) -> str:
    text = str(exc).strip() or exc.__class__.__name__
    return text[:MAX_MESSAGE_CHARS]


def sanitize_error(exc: BaseException) -> tuple[str, str]:
    """Return a stable code and a short, non-sensitive message."""
    from revision_planner.errors import ExamOptimizerError

    if isinstance(exc, RevisionResultTooLarge):
        return "revision_result_too_large", message_text(exc)
    if isinstance(exc, RevisionRequestInvalid):
        return "revision_request_invalid", message_text(exc)
    if isinstance(exc, ExamOptimizerError):
        return "revision_request_invalid", message_text(exc)
    if isinstance(exc, (ValueError, TypeError)):
        return "revision_request_invalid", message_text(exc)
    return "revision_simulation_failed", message_text(exc)


def json_safe(value: object) -> Any:
    """Normalize dataclasses, dates, UUIDs, tuples, and non-finite floats."""
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    if is_dataclass(value) and not isinstance(value, type):
        return json_safe(asdict(value))
    if isinstance(value, Mapping):
        return {str(key): json_safe(item) for key, item in value.items()}
    if isinstance(value, Sequence):
        return [json_safe(item) for item in value]
    return str(value)


__all__ = [
    "RevisionRequestInvalid",
    "RevisionResultTooLarge",
    "json_safe",
    "message_text",
    "sanitize_error",
]
