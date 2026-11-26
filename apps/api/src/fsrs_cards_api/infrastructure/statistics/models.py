"""Exact review-log statistics projection table.

The projection is derived data: one row per ``(user, study day, local hour,
rating, state before, elapsed bucket)`` with an additive review count and
duration sum. It is maintained in the same transaction as the review log and
can always be rebuilt from ``review_logs``. Schema 59 / migration 0061
(ADR 0209).
"""

from __future__ import annotations

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    Table,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.types import StudyDayInt

statistics_review_buckets = Table(
    "statistics_review_buckets",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("study_day", StudyDayInt(), primary_key=True),
    Column("local_hour", Integer, primary_key=True),
    Column("rating", Integer, primary_key=True),
    Column("state_before", Integer, primary_key=True),
    Column("elapsed_bucket", Integer, primary_key=True),
    Column("review_count", Integer, nullable=False),
    Column("duration_ms_sum", BigInteger, nullable=False),
    CheckConstraint(
        "local_hour >= 0 AND local_hour <= 23",
        name="ck_statistics_review_buckets_hour",
    ),
    CheckConstraint(
        "rating IN (1, 2, 3, 4)",
        name="ck_statistics_review_buckets_rating",
    ),
    CheckConstraint(
        "state_before IN (0, 1, 2, 3)",
        name="ck_statistics_review_buckets_state_before",
    ),
    CheckConstraint(
        "elapsed_bucket IN (0, 1, 2)",
        name="ck_statistics_review_buckets_elapsed_bucket",
    ),
    CheckConstraint(
        "review_count > 0",
        name="ck_statistics_review_buckets_count",
    ),
    CheckConstraint(
        "duration_ms_sum >= 0",
        name="ck_statistics_review_buckets_duration",
    ),
)

# Retention and answer-button reads filter by ``state_before`` over a day range;
# the primary key already covers ``(user_id, study_day)``. This index keeps the
# state-filtered scan narrow without a second copy of the counting columns.
Index(
    "ix_statistics_review_buckets_user_id_state_before_study_day",
    statistics_review_buckets.c.user_id,
    statistics_review_buckets.c.state_before,
    statistics_review_buckets.c.study_day,
)

__all__ = ["statistics_review_buckets"]
