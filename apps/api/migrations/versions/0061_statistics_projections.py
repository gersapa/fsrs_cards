"""Add exact review-log statistics projections.

Revision ID: 0061_statistics_projections
Revises: 0060_local_profile_unique
Create Date: 2026-11-26

The statistics screens aggregate reviews by study day, local hour, rating,
state-before, and a bounded elapsed dimension. Those figures are exact
functions of the append-only review log, so they are precomputed into
``statistics_review_buckets`` instead of rescanning the log on every request.
The table is derived data: the backfill below reproduces it from
``review_logs`` in bounded keyset batches, and the downgrade simply drops it.

The stored ``study_day`` and ``utc_offset_minutes`` are reused exactly as
written, so a later timezone change never rewrites history.

See ADR 0209.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.fsrs_adapter.types import (
    StudyDayInt,
    UtcDateTimeMicros,
    UuidBlob,
)

revision: str = "0061_statistics_projections"
down_revision: str | None = "0060_local_profile_unique"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 59
PREVIOUS_SCHEMA_VERSION = 58

MATURE_THRESHOLD_DAYS = 21
BATCH_SIZE = 5000

DIMENSIONS = (
    "user_id",
    "study_day",
    "local_hour",
    "rating",
    "state_before",
    "elapsed_bucket",
)


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _elapsed_bucket(elapsed_study_days: int) -> int:
    if elapsed_study_days <= 0:
        return 0
    if elapsed_study_days < MATURE_THRESHOLD_DAYS:
        return 1
    return 2


def _local_hour(review_time: datetime, utc_offset_minutes: int) -> int:
    return (review_time + timedelta(minutes=utc_offset_minutes)).hour


def _review_logs_table() -> sa.TableClause:
    return sa.table(
        "review_logs",
        sa.column("log_id", UuidBlob()),
        sa.column("user_id", sa.Uuid(as_uuid=True)),
        sa.column("study_day", StudyDayInt()),
        sa.column("review_time", UtcDateTimeMicros()),
        sa.column("utc_offset_minutes", sa.Integer()),
        sa.column("rating", sa.Integer()),
        sa.column("state_before", sa.Integer()),
        sa.column("elapsed_study_days", sa.Integer()),
        sa.column("duration_ms", sa.Integer()),
    )


def _buckets_table() -> sa.TableClause:
    return sa.table(
        "statistics_review_buckets",
        sa.column("user_id", sa.Uuid(as_uuid=True)),
        sa.column("study_day", StudyDayInt()),
        sa.column("local_hour", sa.Integer()),
        sa.column("rating", sa.Integer()),
        sa.column("state_before", sa.Integer()),
        sa.column("elapsed_bucket", sa.Integer()),
        sa.column("review_count", sa.Integer()),
        sa.column("duration_ms_sum", sa.BigInteger()),
    )


def _dialect_insert() -> Any:
    if op.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as dialect_insert
    else:
        from sqlalchemy.dialects.sqlite import insert as dialect_insert
    return dialect_insert


def _backfill() -> None:
    bind = op.get_bind()
    review_logs = _review_logs_table()
    buckets = _buckets_table()
    insert = _dialect_insert()
    columns = (
        review_logs.c.log_id,
        review_logs.c.user_id,
        review_logs.c.study_day,
        review_logs.c.review_time,
        review_logs.c.utc_offset_minutes,
        review_logs.c.rating,
        review_logs.c.state_before,
        review_logs.c.elapsed_study_days,
        review_logs.c.duration_ms,
    )
    last: Any = None
    while True:
        statement = sa.select(*columns)
        if last is not None:
            statement = statement.where(review_logs.c.log_id > last)
        rows = bind.execute(
            statement.order_by(review_logs.c.log_id).limit(BATCH_SIZE)
        ).mappings().all()
        if not rows:
            return
        grouped: dict[tuple[Any, ...], list[int]] = {}
        for row in rows:
            key = (
                row["user_id"],
                row["study_day"],
                _local_hour(
                    row["review_time"], int(row["utc_offset_minutes"])
                ),
                int(row["rating"]),
                int(row["state_before"]),
                _elapsed_bucket(int(row["elapsed_study_days"])),
            )
            duration = int(row["duration_ms"] or 0)
            entry = grouped.get(key)
            if entry is None:
                grouped[key] = [1, duration]
            else:
                entry[0] += 1
                entry[1] += duration
        values = [
            {
                "user_id": key[0],
                "study_day": key[1],
                "local_hour": key[2],
                "rating": key[3],
                "state_before": key[4],
                "elapsed_bucket": key[5],
                "review_count": counts[0],
                "duration_ms_sum": counts[1],
            }
            for key, counts in grouped.items()
        ]
        statement = insert(buckets).values(values)
        statement = statement.on_conflict_do_update(
            index_elements=list(DIMENSIONS),
            set_={
                "review_count": (
                    buckets.c.review_count + statement.excluded.review_count
                ),
                "duration_ms_sum": (
                    buckets.c.duration_ms_sum
                    + statement.excluded.duration_ms_sum
                ),
            },
        )
        bind.execute(statement)
        last = rows[-1]["log_id"]


def upgrade() -> None:
    op.create_table(
        "statistics_review_buckets",
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("study_day", StudyDayInt(), nullable=False),
        sa.Column("local_hour", sa.Integer(), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("state_before", sa.Integer(), nullable=False),
        sa.Column("elapsed_bucket", sa.Integer(), nullable=False),
        sa.Column("review_count", sa.Integer(), nullable=False),
        sa.Column("duration_ms_sum", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint(
            "user_id",
            "study_day",
            "local_hour",
            "rating",
            "state_before",
            "elapsed_bucket",
            name="pk_statistics_review_buckets",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_statistics_review_buckets_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "local_hour >= 0 AND local_hour <= 23",
            name="ck_statistics_review_buckets_hour",
        ),
        sa.CheckConstraint(
            "rating IN (1, 2, 3, 4)",
            name="ck_statistics_review_buckets_rating",
        ),
        sa.CheckConstraint(
            "state_before IN (0, 1, 2, 3)",
            name="ck_statistics_review_buckets_state_before",
        ),
        sa.CheckConstraint(
            "elapsed_bucket IN (0, 1, 2)",
            name="ck_statistics_review_buckets_elapsed_bucket",
        ),
        sa.CheckConstraint(
            "review_count > 0",
            name="ck_statistics_review_buckets_count",
        ),
        sa.CheckConstraint(
            "duration_ms_sum >= 0",
            name="ck_statistics_review_buckets_duration",
        ),
    )
    op.create_index(
        "ix_statistics_review_buckets_user_id_state_before_study_day",
        "statistics_review_buckets",
        ["user_id", "state_before", "study_day"],
    )
    _backfill()
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_statistics_review_buckets_user_id_state_before_study_day",
        table_name="statistics_review_buckets",
    )
    op.drop_table("statistics_review_buckets")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
