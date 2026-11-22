"""The one ordering rule for review-log reads.

Review time is the primary key. ``sequence`` is the card's append order and is
unique per card, so it settles a timestamp tie for one card's history;
``log_id`` settles the remaining tie across cards. Every review-log reader uses
this order, so two reviews at the same instant can never make a result depend on
a random identifier.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement

from .models import review_logs

_ASCENDING: tuple[ColumnElement[Any], ...] = (
    review_logs.c.review_time,
    review_logs.c.sequence,
    review_logs.c.log_id,
)


def review_log_order(*, ascending: bool = True) -> tuple[ColumnElement[Any], ...]:
    """Return the canonical ORDER BY clauses for review-log reads."""

    if ascending:
        return _ASCENDING
    return tuple(column.desc() for column in _ASCENDING)


def review_log_sort_key(
    review_time: datetime,
    sequence: int,
    log_id: UUID,
) -> tuple[datetime, int, UUID]:
    """The in-memory equivalent of :func:`review_log_order`."""

    return (review_time, sequence, log_id)
