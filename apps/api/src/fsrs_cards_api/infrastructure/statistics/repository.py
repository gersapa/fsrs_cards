"""Read-only review-log access for the graphics statistics report."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import date
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import Integer, and_, case, cast, func, select
from sqlalchemy.engine import RowMapping
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.sql.elements import ColumnElement

from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    notes,
)
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import (
    review_log_order,
    review_log_sort_key,
)
from fsrs_cards_api.modules.statistics.models import (
    ELAPSED_MATURE,
    ELAPSED_SAME_DAY,
    ELAPSED_YOUNG,
    MATURE_THRESHOLD_DAYS,
    ReviewBucket,
    ReviewLogRecord,
)

from .models import statistics_review_buckets
from .projections import STATISTICS_RULE_VERSION

_CHUNK_SIZE = 500


class SqlStatisticsRepository:
    """Load the review-log slice the report needs.

    Review history belongs to the *note*, not to the card binding that was
    active when it was written. A note-type change soft-deletes the old
    bindings and creates fresh cards, so scoping by active card ids alone would
    hide every repetition recorded before the conversion. Deck and search
    scopes therefore pass the selected note ids, and the unscoped path keeps
    history while the note is still in the collection. Only a deleted note (or
    a legacy log with no binding) leaves the collection figures.
    """

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def list_review_logs(
        self,
        user_id: UserId,
        card_ids: Collection[UUID] | None = None,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]:
        if card_ids is not None and not card_ids:
            return ()
        statement = select(
            review_logs.c.card_id,
            review_logs.c.rating,
            review_logs.c.review_time,
            review_logs.c.sequence,
            review_logs.c.log_id,
            review_logs.c.study_day,
            review_logs.c.utc_offset_minutes,
            review_logs.c.state_before,
            review_logs.c.elapsed_study_days,
            review_logs.c.duration_ms,
        ).where(review_logs.c.user_id == user_id)
        if since_day is not None:
            statement = statement.where(
                review_logs.c.study_day >= since_day
            )
        if card_ids is None:
            statement = statement.where(_live_review_log_exists()).order_by(
                *review_log_order()
            )
            with self._session_factory() as session:
                return tuple(
                    _record(row)
                    for row in session.execute(statement).mappings()
                )

        records: list[ReviewLogRecord] = []
        identifiers = tuple(card_ids)
        with self._session_factory() as session:
            for offset in range(0, len(identifiers), _CHUNK_SIZE):
                chunk = identifiers[offset : offset + _CHUNK_SIZE]
                rows = session.execute(
                    statement.where(review_logs.c.card_id.in_(chunk)).order_by(
                        *review_log_order()
                    )
                ).mappings()
                records.extend(_record(row) for row in rows)
        records.sort(
            key=lambda record: review_log_sort_key(
                record.review_time,
                record.sequence,
                record.log_id,
            )
        )
        return tuple(records)

    def list_review_logs_for_notes(
        self,
        user_id: UserId,
        note_ids: Collection[UUID],
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]:
        """Load logs for every card binding of the selected live notes.

        Deck and search scopes select notes through their current cards; the
        same note may have older, soft-deleted bindings whose review logs are
        still part of its history.
        """
        if not note_ids:
            return ()
        columns = (
            review_logs.c.card_id,
            review_logs.c.rating,
            review_logs.c.review_time,
            review_logs.c.sequence,
            review_logs.c.log_id,
            review_logs.c.study_day,
            review_logs.c.utc_offset_minutes,
            review_logs.c.state_before,
            review_logs.c.elapsed_study_days,
            review_logs.c.duration_ms,
        )
        records: list[ReviewLogRecord] = []
        identifiers = tuple(note_ids)
        with self._session_factory() as session:
            for offset in range(0, len(identifiers), _CHUNK_SIZE):
                chunk = identifiers[offset : offset + _CHUNK_SIZE]
                statement = select(*columns).where(
                    review_logs.c.user_id == user_id,
                    _review_log_for_notes_exists(chunk),
                )
                if since_day is not None:
                    statement = statement.where(
                        review_logs.c.study_day >= since_day
                    )
                rows = session.execute(
                    statement.order_by(*review_log_order())
                ).mappings()
                records.extend(_record(row) for row in rows)
        records.sort(
            key=lambda record: review_log_sort_key(
                record.review_time,
                record.sequence,
                record.log_id,
            )
        )
        return tuple(records)

    def projection_is_current(self, user_id: UserId) -> bool:
        """Whether this user's projection was built with the current rules."""
        statement = select(users.c.statistics_rule_version).where(
            users.c.user_id == user_id
        )
        with self._session_factory() as session:
            version = session.execute(statement).scalar_one_or_none()
        return version == STATISTICS_RULE_VERSION

    def list_review_buckets(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
        until_day: date | None = None,
    ) -> Sequence[ReviewBucket]:
        statement = select(
            statistics_review_buckets.c.study_day,
            statistics_review_buckets.c.local_hour,
            statistics_review_buckets.c.rating,
            statistics_review_buckets.c.state_before,
            statistics_review_buckets.c.elapsed_bucket,
            statistics_review_buckets.c.review_count,
            statistics_review_buckets.c.duration_ms_sum,
        ).where(statistics_review_buckets.c.user_id == user_id)
        if since_day is not None:
            statement = statement.where(
                statistics_review_buckets.c.study_day >= since_day
            )
        if until_day is not None:
            statement = statement.where(
                statistics_review_buckets.c.study_day <= until_day
            )
        statement = statement.order_by(
            statistics_review_buckets.c.study_day,
            statistics_review_buckets.c.local_hour,
            statistics_review_buckets.c.rating,
            statistics_review_buckets.c.state_before,
            statistics_review_buckets.c.elapsed_bucket,
        )
        with self._session_factory() as session:
            return tuple(
                ReviewBucket(
                    study_day=row["study_day"],
                    hour=int(row["local_hour"]),
                    rating=int(row["rating"]),
                    state_before=int(row["state_before"]),
                    elapsed_bucket=int(row["elapsed_bucket"]),
                    count=int(row["review_count"]),
                    duration_ms=int(row["duration_ms_sum"]),
                )
                for row in session.execute(statement).mappings()
            )

    def list_deleted_review_logs(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]:
        """Load logs whose note is no longer in the collection.

        This is the complement of the live-note join used by an unscoped
        ``list_review_logs`` read: soft-deleted notes, plus any legacy log
        without a definition. A soft-deleted card binding whose note is still
        live is *not* deleted history; its reviews stay in the collection
        figures. Reports use the grouped variant
        ``list_deleted_review_buckets``; this raw form stays for callers and
        tests that need the individual records.
        """
        active = _live_review_log_exists()
        statement = select(
            review_logs.c.card_id,
            review_logs.c.rating,
            review_logs.c.review_time,
            review_logs.c.sequence,
            review_logs.c.log_id,
            review_logs.c.study_day,
            review_logs.c.utc_offset_minutes,
            review_logs.c.state_before,
            review_logs.c.elapsed_study_days,
            review_logs.c.duration_ms,
        ).where(
            review_logs.c.user_id == user_id,
            ~active,
        )
        if since_day is not None:
            statement = statement.where(review_logs.c.study_day >= since_day)
        statement = statement.order_by(*review_log_order())
        with self._session_factory() as session:
            return tuple(
                _record(row) for row in session.execute(statement).mappings()
            )

    def list_deleted_review_buckets(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewBucket]:
        """Group deleted history in SQL instead of loading every log.

        Exact equivalent of grouping ``list_deleted_review_logs`` output: the
        same live-note complement and the same five projection dimensions. A
        large Recycle Bin therefore returns one row per distinct dimension
        tuple instead of one row per review.
        """
        active = _live_review_log_exists()
        with self._session_factory() as session:
            hour = _local_hour_expression(session.get_bind().dialect.name)
            elapsed = case(
                (
                    review_logs.c.elapsed_study_days <= 0,
                    ELAPSED_SAME_DAY,
                ),
                (
                    review_logs.c.elapsed_study_days < MATURE_THRESHOLD_DAYS,
                    ELAPSED_YOUNG,
                ),
                else_=ELAPSED_MATURE,
            )
            statement = (
                select(
                    review_logs.c.study_day,
                    hour.label("local_hour"),
                    review_logs.c.rating,
                    review_logs.c.state_before,
                    elapsed.label("elapsed_bucket"),
                    func.count().label("review_count"),
                    func.coalesce(
                        func.sum(review_logs.c.duration_ms), 0
                    ).label("duration_ms_sum"),
                )
                .where(
                    review_logs.c.user_id == user_id,
                    ~active,
                )
                .group_by(
                    review_logs.c.study_day,
                    hour,
                    review_logs.c.rating,
                    review_logs.c.state_before,
                    elapsed,
                )
            )
            if since_day is not None:
                statement = statement.where(
                    review_logs.c.study_day >= since_day
                )
            return tuple(
                ReviewBucket(
                    study_day=row["study_day"],
                    hour=int(row["local_hour"]),
                    rating=int(row["rating"]),
                    state_before=int(row["state_before"]),
                    elapsed_bucket=int(row["elapsed_bucket"]),
                    count=int(row["review_count"]),
                    duration_ms=int(row["duration_ms_sum"]),
                )
                for row in session.execute(statement).mappings()
            )


def _live_review_log_exists() -> ColumnElement[bool]:
    """Correlated EXISTS for logs whose note is still in the collection.

    The card binding may be soft-deleted: changing a note type replaces the
    bindings but keeps the live note and its append-only review history. A
    deleted note (Recycle Bin) removes that history from the collection
    figures until it is restored.
    """
    return (
        select(1)
        .select_from(
            card_definitions.join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
        )
        .where(
            card_definitions.c.user_id == review_logs.c.user_id,
            card_definitions.c.fsrs_card_id == review_logs.c.card_id,
            notes.c.deleted_at.is_(None),
        )
        .correlate(review_logs)
        .exists()
    )


def _review_log_for_notes_exists(
    note_ids: Collection[UUID],
) -> ColumnElement[bool]:
    """Correlated EXISTS for logs on any binding of the selected live notes."""
    return (
        select(1)
        .select_from(
            card_definitions.join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
        )
        .where(
            card_definitions.c.user_id == review_logs.c.user_id,
            card_definitions.c.fsrs_card_id == review_logs.c.card_id,
            card_definitions.c.note_id.in_(note_ids),
            notes.c.deleted_at.is_(None),
        )
        .correlate(review_logs)
        .exists()
    )


def _local_hour_expression(dialect: str) -> ColumnElement[int]:
    """Stored UTC timestamp plus the log's offset, as a 0-23 hour.

    Mirrors ``local_hour`` in the statistics module. SQLite stores review times
    as microseconds since the epoch; PostgreSQL stores a timestamptz.
    """
    offset_seconds = review_logs.c.utc_offset_minutes * 60
    if dialect == "sqlite":
        # Stored as microseconds; cast to a plain integer type so the
        # arithmetic bind parameters do not inherit the timestamp type.
        micros = cast(review_logs.c.review_time, Integer)
        return cast(
            (micros + offset_seconds * 1_000_000) / 3_600_000_000,
            Integer,
        ) % 24
    seconds = func.extract("epoch", review_logs.c.review_time) + offset_seconds
    return cast(func.floor(seconds / 3600), Integer) % 24


def _record(row: RowMapping) -> ReviewLogRecord:
    duration = row["duration_ms"]
    return ReviewLogRecord(
        card_id=row["card_id"],
        rating=int(row["rating"]),
        review_time=row["review_time"],
        sequence=int(row["sequence"]),
        log_id=row["log_id"],
        study_day=row["study_day"],
        utc_offset_minutes=int(row["utc_offset_minutes"]),
        state_before=int(row["state_before"]),
        elapsed_study_days=int(row["elapsed_study_days"]),
        duration_ms=None if duration is None else int(duration),
    )


__all__ = ["SqlStatisticsRepository"]
