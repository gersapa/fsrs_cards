"""Read-only review-log access for the graphics statistics report."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import date
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import Integer, and_, case, cast, func, literal, or_, select
from sqlalchemy.engine import RowMapping
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import CTE, Select

from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    card_suspensions,
    notes,
)
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import (
    review_log_order,
    review_log_sort_key,
)
from fsrs_cards_api.modules.statistics.models import (
    ELAPSED_MATURE,
    ELAPSED_SAME_DAY,
    ELAPSED_YOUNG,
    MATURE_THRESHOLD_DAYS,
    STEPS_ELAPSED_MATURE,
    STEPS_ELAPSED_SAME_DAY,
    STEPS_ELAPSED_SUPERMATURE,
    STEPS_ELAPSED_YOUNG,
    SUPERMATURE_THRESHOLD_DAYS,
    ReviewBucket,
    ReviewLogRecord,
    StepsActivityBucket,
    StepsDailyTransitions,
    StepsSampleRecord,
    StepsSummaryCard,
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

    def list_steps_samples(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date | None = None,
    ) -> Sequence[StepsSampleRecord]:
        """Extract the six short-term sample groups for one scope.

        ``preset_id=None`` means the whole collection. Otherwise the card's
        *current* ``preset_id`` is authoritative, matching what the scheduler
        reads. The first learning review anchors groups 1-5; every review-state
        failure anchors a relearning sample.
        """
        scoped = _steps_scoped_logs(user_id, preset_id)
        firsts = (
            select(
                scoped.c.card_id,
                func.min(
                    case(
                        (scoped.c.state_before.in_((0, 1)), scoped.c.rn),
                        else_=None,
                    )
                ).label("first_rn"),
            )
            .group_by(scoped.c.card_id)
            .cte("steps_firsts")
        )
        anchors = scoped.alias("steps_anchor")
        following = scoped.alias("steps_following")
        second = scoped.alias("steps_second")
        third = scoped.alias("steps_third")
        failing = scoped.alias("steps_failing")
        next_after_fail = scoped.alias("steps_next_after_fail")

        anchor_period = (
            [] if since_day is None else [anchors.c.study_day >= since_day]
        )
        learning = (
            select(
                anchors.c.rating.label("group"),
                anchors.c.review_time.label("start_time"),
                following.c.review_time.label("end_time"),
                case((following.c.rating == 1, 0), else_=1).label("recall"),
            )
            .select_from(
                anchors.join(
                    firsts,
                    anchors.c.card_id == firsts.c.card_id,
                ).join(
                    following,
                    and_(
                        following.c.card_id == anchors.c.card_id,
                        following.c.rn == anchors.c.rn + 1,
                    ),
                )
            )
            .where(
                anchors.c.rn == firsts.c.first_rn,
                anchors.c.rating.in_((1, 2, 3)),
                *anchor_period,
            )
        )
        transitions = (
            select(
                case((anchors.c.rating == 1, 4), else_=5).label("group"),
                second.c.review_time.label("start_time"),
                third.c.review_time.label("end_time"),
                case((third.c.rating == 1, 0), else_=1).label("recall"),
            )
            .select_from(
                anchors.join(
                    firsts,
                    anchors.c.card_id == firsts.c.card_id,
                )
                .join(
                    second,
                    and_(
                        second.c.card_id == anchors.c.card_id,
                        second.c.rn == anchors.c.rn + 1,
                    ),
                )
                .join(
                    third,
                    and_(
                        third.c.card_id == anchors.c.card_id,
                        third.c.rn == anchors.c.rn + 2,
                    ),
                )
            )
            .where(
                anchors.c.rn == firsts.c.first_rn,
                or_(
                    and_(anchors.c.rating == 1, second.c.rating == 3),
                    and_(anchors.c.rating == 3, second.c.rating == 1),
                ),
                *anchor_period,
            )
        )
        lapses = (
            select(
                literal(0, Integer).label("group"),
                failing.c.review_time.label("start_time"),
                next_after_fail.c.review_time.label("end_time"),
                case((next_after_fail.c.rating == 1, 0), else_=1).label("recall"),
            )
            .select_from(
                failing.join(
                    next_after_fail,
                    and_(
                        next_after_fail.c.card_id == failing.c.card_id,
                        next_after_fail.c.rn == failing.c.rn + 1,
                    ),
                )
            )
            .where(
                failing.c.state_before == 2,
                failing.c.rating == 1,
                *(
                    []
                    if since_day is None
                    else [failing.c.study_day >= since_day]
                ),
            )
        )
        statement = learning.union_all(transitions, lapses)
        with self._session_factory() as session:
            rows = session.execute(statement).mappings().all()
        return tuple(
            StepsSampleRecord(
                group=int(row["group"]),
                delay_seconds=(
                    row["end_time"] - row["start_time"]
                ).total_seconds(),
                recall=int(row["recall"]),
            )
            for row in rows
        )

    def list_steps_activity(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date,
    ) -> Sequence[StepsActivityBucket]:
        """Review aggregates for the Today and Retention tables.

        Elapsed gaps use the log's ``elapsed_study_days`` (the review log does
        not store the previous interval), which matches the app's true
        retention approximation. Lagging buckets let one query serve both the
        young/mature retention table and the supermature Today column.
        """
        logs = _steps_log_scope(user_id, preset_id).cte("steps_activity_logs")
        elapsed = case(
            (logs.c.elapsed_study_days <= 0, STEPS_ELAPSED_SAME_DAY),
            (
                logs.c.elapsed_study_days < MATURE_THRESHOLD_DAYS,
                STEPS_ELAPSED_YOUNG,
            ),
            (
                logs.c.elapsed_study_days < SUPERMATURE_THRESHOLD_DAYS,
                STEPS_ELAPSED_MATURE,
            ),
            else_=STEPS_ELAPSED_SUPERMATURE,
        ).label("elapsed_bucket")
        statement = (
            select(
                logs.c.study_day,
                logs.c.rating,
                logs.c.state_before,
                logs.c.state_after,
                elapsed,
                func.count().label("count"),
                func.coalesce(func.sum(logs.c.duration_ms), 0).label(
                    "duration_ms"
                ),
            )
            .where(logs.c.study_day >= since_day)
            .group_by(
                logs.c.study_day,
                logs.c.rating,
                logs.c.state_before,
                logs.c.state_after,
                elapsed,
            )
        )
        with self._session_factory() as session:
            rows = session.execute(statement).mappings().all()
        return tuple(
            StepsActivityBucket(
                study_day=row["study_day"],
                rating=int(row["rating"]),
                state_before=int(row["state_before"]),
                state_after=int(row["state_after"]),
                elapsed_bucket=int(row["elapsed_bucket"]),
                count=int(row["count"]),
                duration_ms=int(row["duration_ms"]),
            )
            for row in rows
        )

    def list_steps_daily_transitions(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date,
    ) -> Sequence[StepsDailyTransitions]:
        """Cards that graduated to review or completed relearning, per day."""
        logs = _steps_log_scope(user_id, preset_id).cte("steps_transition_logs")
        learned = case(
            (
                and_(
                    logs.c.state_before == 0,
                    logs.c.state_after == 2,
                ),
                logs.c.card_id,
            ),
            else_=None,
        )
        relearned = case(
            (
                and_(
                    logs.c.state_before == 3,
                    logs.c.state_after == 2,
                ),
                logs.c.card_id,
            ),
            else_=None,
        )
        statement = (
            select(
                logs.c.study_day,
                func.count(func.distinct(learned)).label("learned"),
                func.count(func.distinct(relearned)).label("relearned"),
            )
            .where(logs.c.study_day >= since_day)
            .group_by(logs.c.study_day)
        )
        with self._session_factory() as session:
            rows = session.execute(statement).mappings().all()
        return tuple(
            StepsDailyTransitions(
                study_day=row["study_day"],
                learned=int(row["learned"]),
                relearned=int(row["relearned"]),
            )
            for row in rows
        )

    def list_steps_summary_cards(
        self,
        user_id: UserId,
        preset_id: UUID | None,
    ) -> Sequence[StepsSummaryCard]:
        """Cards and their preset for the FSRS Stats summary."""
        conditions = [cards.c.user_id == user_id]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        statement = (
            select(
                cards.c.card_id,
                cards.c.preset_id,
                cards.c.state,
                cards.c.stability,
                cards.c.last_review,
                card_suspensions.c.card_id.is_not(None).label("suspended"),
            )
            .select_from(
                cards.outerjoin(
                    card_suspensions,
                    and_(
                        card_suspensions.c.user_id == cards.c.user_id,
                        card_suspensions.c.card_id == cards.c.card_id,
                    ),
                )
            )
            .where(*conditions)
        )
        with self._session_factory() as session:
            rows = session.execute(statement).mappings().all()
        return tuple(
            StepsSummaryCard(
                card_id=row["card_id"],
                preset_id=row["preset_id"],
                state=int(row["state"]),
                stability=row["stability"],
                last_review=row["last_review"],
                suspended=bool(row["suspended"]),
            )
            for row in rows
        )

    def steps_review_time_ms(
        self,
        user_id: UserId,
        preset_id: UUID | None,
    ) -> int:
        """Total review time for studied, non-suspended, live cards."""
        conditions = [
            review_logs.c.user_id == user_id,
            cards.c.user_id == review_logs.c.user_id,
            cards.c.card_id == review_logs.c.card_id,
            cards.c.state != 0,
            card_suspensions.c.card_id.is_(None),
            _live_review_log_exists(),
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        statement = (
            select(func.coalesce(func.sum(review_logs.c.duration_ms), 0))
            .select_from(
                review_logs.join(
                    cards,
                    and_(
                        cards.c.user_id == review_logs.c.user_id,
                        cards.c.card_id == review_logs.c.card_id,
                    ),
                ).outerjoin(
                    card_suspensions,
                    and_(
                        card_suspensions.c.user_id == review_logs.c.user_id,
                        card_suspensions.c.card_id == review_logs.c.card_id,
                    ),
                )
            )
            .where(*conditions)
        )
        with self._session_factory() as session:
            return int(session.execute(statement).scalar_one() or 0)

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


def _steps_scoped_logs(user_id: UserId, preset_id: UUID | None) -> CTE:
    """All live review logs for one scope, ranked within each card."""

    return _steps_log_scope(user_id, preset_id).add_columns(
        func.row_number()
        .over(
            partition_by=review_logs.c.card_id,
            order_by=review_log_order(),
        )
        .label("rn")
    ).cte("steps_scoped")


def _steps_log_scope(
    user_id: UserId,
    preset_id: UUID | None,
) -> Select[Any]:
    """Live review logs for one preset, or the whole collection."""

    conditions = [
        review_logs.c.user_id == user_id,
        _live_review_log_exists(),
    ]
    if preset_id is not None:
        card_scope = (
            select(1)
            .select_from(cards)
            .where(
                cards.c.user_id == review_logs.c.user_id,
                cards.c.card_id == review_logs.c.card_id,
                cards.c.preset_id == preset_id,
            )
            .correlate(review_logs)
            .exists()
        )
        conditions.append(card_scope)
    return select(
        review_logs.c.card_id,
        review_logs.c.rating,
        review_logs.c.review_time,
        review_logs.c.study_day,
        review_logs.c.state_before,
        review_logs.c.state_after,
        review_logs.c.elapsed_study_days,
        review_logs.c.duration_ms,
    ).where(*conditions)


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
