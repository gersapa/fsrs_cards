"""Maintain the exact statistics projection from the review log.

Every append increments the matching bucket, undo decrements it, and bulk
writers (import, permanent purge) rebuild the affected user from
``review_logs``. All the projection does is re-express the log's stored
``study_day``, stored UTC offset, rating, state-before, and bounded elapsed
dimension; it never re-derives the timezone or day-start rules.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs
from fsrs_cards_api.modules.statistics.models import elapsed_bucket, local_hour

from .models import statistics_review_buckets

# Bump this whenever a rule baked into the projection changes (the elapsed
# bucket boundaries, the local-hour derivation, or the stored dimensions).
# Reads fall back to the raw log for users whose stored version differs, and
# ``scripts/recompute_statistics.py`` rebuilds and stamps the new version.
STATISTICS_RULE_VERSION = 1

_DEFAULT_BATCH_SIZE = 5000
_DIMENSIONS = (
    "user_id",
    "study_day",
    "local_hour",
    "rating",
    "state_before",
    "elapsed_bucket",
)


def _day(value: Any) -> date:
    raw = getattr(value, "value", value)
    if isinstance(raw, date):
        return raw
    raise TypeError(f"Expected a study day, got {type(value)!r}")


def _insert_statement(dialect_name: str) -> Any:
    if dialect_name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        return pg_insert(statistics_review_buckets)
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert

    return sqlite_insert(statistics_review_buckets)


def _increment(session: Session, values: Mapping[str, Any]) -> None:
    insert = _insert_statement(session.get_bind().dialect.name)
    statement = insert.values(**dict(values))
    statement = statement.on_conflict_do_update(
        index_elements=list(_DIMENSIONS),
        set_={
            "review_count": (
                statistics_review_buckets.c.review_count
                + statement.excluded.review_count
            ),
            "duration_ms_sum": (
                statistics_review_buckets.c.duration_ms_sum
                + statement.excluded.duration_ms_sum
            ),
        },
    )
    session.execute(statement)


def _values(
    *,
    user_id: UUID | str,
    study_day: date,
    review_time: Any,
    utc_offset_minutes: int,
    rating: int,
    state_before: int,
    elapsed_study_days: int,
    count: int,
    duration_ms: int,
) -> dict[str, Any]:
    return {
        "user_id": user_id,
        "study_day": study_day,
        "local_hour": local_hour(review_time, utc_offset_minutes),
        "rating": int(rating),
        "state_before": int(state_before),
        "elapsed_bucket": elapsed_bucket(int(elapsed_study_days)),
        "review_count": count,
        "duration_ms_sum": duration_ms,
    }


def record_log(
    session: Session,
    user_id: UUID | str,
    *,
    study_day: Any,
    review_time: Any,
    utc_offset_minutes: int,
    rating: int,
    state_before: int,
    elapsed_study_days: int,
    duration_ms: int | None,
) -> None:
    """Add one appended review log to the projection."""
    _increment(
        session,
        _values(
            user_id=user_id,
            study_day=_day(study_day),
            review_time=review_time,
            utc_offset_minutes=int(utc_offset_minutes),
            rating=rating,
            state_before=state_before,
            elapsed_study_days=elapsed_study_days,
            count=1,
            duration_ms=int(duration_ms or 0),
        ),
    )


def remove_log(
    session: Session,
    user_id: UUID | str,
    *,
    study_day: Any,
    review_time: Any,
    utc_offset_minutes: int,
    rating: int,
    state_before: int,
    elapsed_study_days: int,
    duration_ms: int | None,
) -> None:
    """Remove one undone review log from the projection."""
    values = _values(
        user_id=user_id,
        study_day=_day(study_day),
        review_time=review_time,
        utc_offset_minutes=int(utc_offset_minutes),
        rating=rating,
        state_before=state_before,
        elapsed_study_days=elapsed_study_days,
        count=1,
        duration_ms=int(duration_ms or 0),
    )
    conditions = [
        statistics_review_buckets.c[name] == values[name] for name in _DIMENSIONS
    ]
    # Delete a bucket that would fall to zero before decrementing the rest; the
    # ``review_count > 0`` check forbids ever storing a zero row.
    session.execute(
        delete(statistics_review_buckets).where(
            *conditions,
            statistics_review_buckets.c.review_count <= 1,
        )
    )
    session.execute(
        update(statistics_review_buckets)
        .where(*conditions)
        .values(
            review_count=statistics_review_buckets.c.review_count - 1,
            duration_ms_sum=(
                statistics_review_buckets.c.duration_ms_sum
                - values["duration_ms_sum"]
            ),
        )
    )


def record_review_log(session: Session, user_id: UUID | str, log: Any) -> None:
    """Add one appended ``ReviewLog`` value to the projection."""
    record_log(
        session,
        user_id,
        study_day=log.study_day,
        review_time=log.review_time,
        utc_offset_minutes=log.utc_offset_minutes,
        rating=int(log.rating),
        state_before=int(log.state_before),
        elapsed_study_days=log.elapsed_study_days,
        duration_ms=log.duration_ms,
    )


def remove_review_log(session: Session, user_id: UUID | str, log: Any) -> None:
    """Remove one undone ``ReviewLog`` value from the projection."""
    remove_log(
        session,
        user_id,
        study_day=log.study_day,
        review_time=log.review_time,
        utc_offset_minutes=log.utc_offset_minutes,
        rating=int(log.rating),
        state_before=int(log.state_before),
        elapsed_study_days=log.elapsed_study_days,
        duration_ms=log.duration_ms,
    )


def rebuild_user(
    session: Session,
    user_id: UUID | str,
    *,
    batch_size: int = _DEFAULT_BATCH_SIZE,
) -> None:
    """Recompute one user's projection exactly from ``review_logs``.

    Runs inside the caller's transaction and in bounded keyset batches, so a
    large library never loads the whole history at once. On completion the
    user's stored rule version matches ``STATISTICS_RULE_VERSION``, which makes
    the projection eligible for reads again.
    """
    session.execute(
        delete(statistics_review_buckets).where(
            statistics_review_buckets.c.user_id == user_id
        )
    )
    columns = (
        review_logs.c.log_id,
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
        statement = select(*columns).where(review_logs.c.user_id == user_id)
        if last is not None:
            statement = statement.where(review_logs.c.log_id > last)
        rows = session.execute(
            statement.order_by(review_logs.c.log_id).limit(batch_size)
        ).all()
        if not rows:
            break
        grouped: dict[tuple[date, int, int, int, int], list[int]] = {}
        for row in rows:
            key = (
                _day(row.study_day),
                local_hour(row.review_time, int(row.utc_offset_minutes)),
                int(row.rating),
                int(row.state_before),
                elapsed_bucket(int(row.elapsed_study_days)),
            )
            entry = grouped.get(key)
            duration = int(row.duration_ms or 0)
            if entry is None:
                grouped[key] = [1, duration]
            else:
                entry[0] += 1
                entry[1] += duration
        for key, (count, duration) in grouped.items():
            _increment(
                session,
                {
                    "user_id": user_id,
                    "study_day": key[0],
                    "local_hour": key[1],
                    "rating": key[2],
                    "state_before": key[3],
                    "elapsed_bucket": key[4],
                    "review_count": count,
                    "duration_ms_sum": duration,
                },
            )
        last = rows[-1].log_id
    session.execute(
        update(users)
        .where(users.c.user_id == user_id)
        .values(statistics_rule_version=STATISTICS_RULE_VERSION)
    )


__all__ = [
    "STATISTICS_RULE_VERSION",
    "rebuild_user",
    "record_log",
    "record_review_log",
    "remove_log",
    "remove_review_log",
]
