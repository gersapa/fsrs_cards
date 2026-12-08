"""SQLAlchemy repositories implementing the fsrs-full persistence ports.

Repositories are transaction-bound: they share one :class:`~sqlalchemy.orm.Session`
and never commit. Daily-slot claims count committed logs plus reservations made
inside the current transaction; the surrounding ``BEGIN IMMEDIATE`` transaction
serializes competing writers.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from dataclasses import replace
from datetime import datetime
from itertools import pairwise
from typing import TYPE_CHECKING, Any, TypeVar, cast
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.domain.dto import LapseCounts, RatingCounts
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.errors import (
    CardNotFound,
    ConcurrencyConflict,
    DailyLimitExceeded,
    DuplicateReview,
    PresetInUse,
    PresetNotFound,
    ValidationError,
)
from fsrs_core.kernel.ids import CardId, PresetId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.repositories import DailySlotKind
from sqlalchemy import (
    ColumnElement,
    and_,
    case,
    delete,
    exists,
    func,
    insert,
    or_,
    select,
    update,
)
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
    mark_card_dirty,
)
from fsrs_cards_api.infrastructure.statistics.projections import (
    record_review_log as record_statistics_log,
)
from fsrs_cards_api.modules.content.daily_limits import DailyLimitClaim
from fsrs_cards_api.modules.content.rsd import RsdInput
from fsrs_cards_api.shared.errors import ApiError

from .errors import (
    describe,
    is_foreign_key_violation,
    unique_conflict_columns,
)
from .mappers import (
    card_from_row,
    card_to_values,
    preset_from_row,
    preset_to_values,
    review_log_from_row,
    review_log_to_values,
    settings_from_row,
    settings_to_values,
)
from .models import cards, presets, review_logs, user_settings
from .review_order import review_log_order

if TYPE_CHECKING:
    from fsrs_cards_api.infrastructure.reviews.undo import ReviewUndoSnapshotWriter

_MAX_INTERVAL_BIN = 2**31 - 1

SlotKey = tuple[UserId, UUID, DailySlotKind, StudyDay]

IdT = TypeVar("IdT", bound=UUID)


def _bin_interval(days: int, edges: Sequence[int]) -> tuple[int, int]:
    if days < edges[0]:
        return (0, edges[0])
    for low, high in pairwise(edges):
        if low <= days < high:
            return (low, high)
    return (edges[-1], _MAX_INTERVAL_BIN)


def _state_values(states: Collection[State]) -> list[int]:
    return [int(state) for state in states]


def _execute_update(session: Session, statement: Any) -> int:
    result = session.execute(statement)
    return int(cast(CursorResult[Any], result).rowcount)


def _cursor_after_due(
    after: tuple[datetime, IdT],
    due_column: Any,
    id_column: Any,
    *,
    descending: bool = False,
) -> ColumnElement[bool]:
    cursor_due, cursor_id = after
    if descending:
        return or_(
            due_column < cursor_due,
            and_(due_column == cursor_due, id_column < cursor_id),
        )
    return or_(
        due_column > cursor_due,
        and_(due_column == cursor_due, id_column > cursor_id),
    )


def _cursor_after_review(
    review_time_column: Any,
    sequence_column: Any,
    id_column: Any,
    *,
    cursor_time: datetime,
    cursor_sequence: int,
    cursor_id: ReviewLogId,
    ascending: bool,
) -> ColumnElement[bool]:
    """Cursor for the ``(review_time, sequence, id)`` review-log order.

    ``sequence`` is unique per card, so it settles a timestamp tie for one
    card's history. Across cards the id settles the remaining tie, keeping the
    page boundary exact.
    """
    if ascending:
        return or_(
            review_time_column > cursor_time,
            and_(
                review_time_column == cursor_time,
                sequence_column > cursor_sequence,
            ),
            and_(
                review_time_column == cursor_time,
                sequence_column == cursor_sequence,
                id_column > cursor_id,
            ),
        )
    return or_(
        review_time_column < cursor_time,
        and_(
            review_time_column == cursor_time,
            sequence_column < cursor_sequence,
        ),
        and_(
            review_time_column == cursor_time,
            sequence_column == cursor_sequence,
            id_column < cursor_id,
        ),
    )


def _stats_conditions(
    user_id: UserId,
    *,
    preset_ids: Collection[PresetId] | None,
    from_day: StudyDay,
    to_day: StudyDay,
) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = [
        review_logs.c.user_id == user_id,
        review_logs.c.study_day >= from_day.value,
        review_logs.c.study_day <= to_day.value,
    ]
    if preset_ids is not None:
        conditions.append(review_logs.c.preset_id.in_(list(preset_ids)))
    return conditions


class SqlCardRepository:
    def __init__(
        self,
        session: Session,
        *,
        undo_writer: ReviewUndoSnapshotWriter | None = None,
    ) -> None:
        self._session = session
        self._browser_index = SqlBrowserIndexRepository(session)
        self._undo_writer = undo_writer
        # Presets resolved in this unit of work; a note import creates every
        # card in one UoW, so the same preset is checked once, not per card.
        self._presets: set[tuple[UserId, PresetId]] = set()

    def _preset_exists(self, user_id: UserId, preset_id: PresetId) -> bool:
        key = (user_id, preset_id)
        if key in self._presets:
            return True
        found = self._session.execute(
            select(presets.c.preset_id).where(
                presets.c.user_id == user_id,
                presets.c.preset_id == preset_id,
            )
        ).scalar_one_or_none()
        if found is not None:
            self._presets.add(key)
        return found is not None

    def _require_preset(self, user_id: UserId, preset_id: PresetId) -> None:
        if not self._preset_exists(user_id, preset_id):
            raise PresetNotFound(preset_id)

    def get(self, user_id: UserId, card_id: CardId) -> Card | None:
        row = self._session.execute(
            select(cards).where(
                cards.c.user_id == user_id,
                cards.c.card_id == card_id,
            )
        ).mappings().first()
        return card_from_row(row) if row is not None else None

    def get_many(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[Card]:
        wanted = list(card_ids)
        if not wanted:
            return ()
        rows = self._session.execute(
            select(cards).where(
                cards.c.user_id == user_id,
                cards.c.card_id.in_(wanted),
            )
        ).mappings()
        return tuple(card_from_row(row) for row in rows)

    def list_rsd_inputs(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[RsdInput]:
        """Narrow scheduling projection for RSD; no full ``Card`` loads.

        Chunked so a large candidate set never becomes one oversized ``IN``
        list. The returned order follows ``card_ids`` and skips missing rows.
        """
        wanted = list(dict.fromkeys(card_ids))
        if not wanted:
            return ()
        found: dict[CardId, RsdInput] = {}
        for start in range(0, len(wanted), 400):
            chunk = wanted[start : start + 400]
            rows = self._session.execute(
                select(
                    cards.c.card_id,
                    cards.c.preset_id,
                    cards.c.stability,
                    cards.c.last_review,
                    cards.c.retention_override,
                ).where(
                    cards.c.user_id == user_id,
                    cards.c.card_id.in_(chunk),
                )
            ).all()
            for (
                card_id,
                preset_id,
                stability,
                last_review,
                retention_override,
            ) in rows:
                found[card_id] = RsdInput(
                    card_id=card_id,
                    preset_id=preset_id,
                    stability=stability,
                    last_review=last_review,
                    retention_override=retention_override,
                )
        return tuple(found[card_id] for card_id in wanted if card_id in found)

    def add(self, user_id: UserId, card: Card) -> None:
        if card.user_id != user_id:
            raise ValidationError("card does not belong to this user")
        self._require_preset(user_id, card.preset_id)
        try:
            self._session.execute(insert(cards).values(**card_to_values(card)))
        except IntegrityError as exc:
            columns = unique_conflict_columns(exc)
            if columns and "cards.card_id" in columns:
                raise ValidationError(f"card already exists: {card.id}") from exc
            raise ValidationError(describe(exc)) from exc
        mark_card_dirty(self._session, user_id, card.id)

    def save(self, user_id: UserId, card: Card, *, expected_version: int) -> Card:
        existing = self.get(user_id, card.id)
        if existing is None:
            raise CardNotFound(card.id)
        if card.user_id != user_id:
            raise ValidationError("card does not belong to this user")
        self._require_preset(user_id, card.preset_id)
        if existing.version != expected_version:
            raise ConcurrencyConflict(expected_version, existing.version)
        if self._undo_writer is not None:
            # Hand the pre-update row to the log repository; only a matching
            # log appended in this transaction turns it into an undo snapshot.
            self._undo_writer.capture(user_id, existing)

        saved = replace(card, version=expected_version + 1)
        updated_rows = _execute_update(
            self._session,
            update(cards)
            .where(
                cards.c.card_id == card.id,
                cards.c.user_id == user_id,
                cards.c.version == expected_version,
            )
            .values(**card_to_values(saved)),
        )
        if updated_rows != 1:
            current = self.get(user_id, card.id)
            actual = current.version if current is not None else -1
            raise ConcurrencyConflict(expected_version, actual)
        if (
            saved.preset_id == existing.preset_id
            and saved.retention_override == existing.retention_override
        ):
            # A review or a reschedule only touches the scheduling columns; the
            # note-level projection (retention, priority, text) is unchanged.
            self._browser_index.sync_card_scheduling(
                user_id,
                saved.id,
                state=int(saved.state),
                due=saved.due,
                reps=saved.reps,
                lapses=saved.lapses,
                stability=saved.stability,
                difficulty=saved.difficulty,
                last_review=saved.last_review,
            )
        else:
            mark_card_dirty(self._session, user_id, card.id)
        return saved

    def list_due_cards(
        self,
        user_id: UserId,
        *,
        now_utc: datetime,
        states: Collection[State],
        preset_id: PresetId | None = None,
        limit: int,
        after: tuple[datetime, CardId] | None = None,
    ) -> Sequence[Card]:
        if limit <= 0 or not states:
            return ()
        conditions: list[ColumnElement[bool]] = [
            cards.c.user_id == user_id,
            cards.c.state.in_(_state_values(states)),
            cards.c.due <= now_utc,
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        if after is not None:
            conditions.append(
                _cursor_after_due(after, cards.c.due, cards.c.card_id)
            )
        rows = self._session.execute(
            select(cards)
            .where(*conditions)
            .order_by(cards.c.due, cards.c.card_id)
            .limit(limit)
        ).mappings()
        return tuple(card_from_row(row) for row in rows)

    def list_new_cards(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId | None = None,
        limit: int,
        after: tuple[datetime, CardId] | None = None,
    ) -> Sequence[Card]:
        if limit <= 0:
            return ()
        conditions: list[ColumnElement[bool]] = [
            cards.c.user_id == user_id,
            cards.c.state == int(State.NEW),
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        if after is not None:
            conditions.append(
                _cursor_after_due(after, cards.c.created_at, cards.c.card_id)
            )
        rows = self._session.execute(
            select(cards)
            .where(*conditions)
            .order_by(cards.c.created_at, cards.c.card_id)
            .limit(limit)
        ).mappings()
        return tuple(card_from_row(row) for row in rows)

    def count_due_cards(
        self,
        user_id: UserId,
        *,
        now_utc: datetime,
        states: Collection[State],
        preset_id: PresetId | None = None,
    ) -> int:
        if not states:
            return 0
        conditions: list[ColumnElement[bool]] = [
            cards.c.user_id == user_id,
            cards.c.state.in_(_state_values(states)),
            cards.c.due <= now_utc,
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        return int(
            self._session.execute(
                select(func.count()).select_from(cards).where(*conditions)
            ).scalar_one()
        )

    def count_due_between(
        self,
        user_id: UserId,
        *,
        start_utc: datetime,
        end_utc: datetime,
        states: Collection[State],
        preset_id: PresetId | None = None,
    ) -> int:
        if not states:
            return 0
        conditions: list[ColumnElement[bool]] = [
            cards.c.user_id == user_id,
            cards.c.state.in_(_state_values(states)),
            cards.c.due >= start_utc,
            cards.c.due < end_utc,
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        return int(
            self._session.execute(
                select(func.count()).select_from(cards).where(*conditions)
            ).scalar_one()
        )

    def count_new_cards(self, user_id: UserId, *, preset_id: PresetId | None = None) -> int:
        conditions: list[ColumnElement[bool]] = [
            cards.c.user_id == user_id,
            cards.c.state == int(State.NEW),
        ]
        if preset_id is not None:
            conditions.append(cards.c.preset_id == preset_id)
        return int(
            self._session.execute(
                select(func.count()).select_from(cards).where(*conditions)
            ).scalar_one()
        )

    def delete(self, user_id: UserId, card_id: CardId, *, expected_version: int) -> None:
        existing = self.get(user_id, card_id)
        if existing is None:
            raise CardNotFound(card_id)
        if existing.version != expected_version:
            raise ConcurrencyConflict(expected_version, existing.version)
        try:
            self._session.execute(
                delete(cards).where(
                    cards.c.user_id == user_id,
                    cards.c.card_id == card_id,
                )
            )
        except IntegrityError as exc:
            if is_foreign_key_violation(exc):
                raise ValidationError(
                    "card still has review history and cannot be deleted"
                ) from exc
            raise ValidationError(describe(exc)) from exc


class SqlReviewLogRepository:
    def __init__(
        self,
        session: Session,
        *,
        bypass_claims: bool = False,
        undo_writer: ReviewUndoSnapshotWriter | None = None,
        current_episode_only: bool = False,
        daily_claim: DailyLimitClaim | None = None,
    ) -> None:
        self._session = session
        self._bypass_claims = bypass_claims
        self._reservations: dict[SlotKey, int] = {}
        self._browser_index = SqlBrowserIndexRepository(session)
        self._undo_writer = undo_writer
        self._current_episode_only = current_episode_only
        self._daily_claim = daily_claim

    def add(self, user_id: UserId, log: ReviewLog) -> None:
        if log.user_id != user_id:
            raise ValidationError("review log does not belong to this user")
        duplicate = self._session.execute(
            select(review_logs.c.log_id).where(review_logs.c.log_id == log.id)
        ).scalar_one_or_none()
        if duplicate is not None:
            raise DuplicateReview(log.id)
        # ``sequence`` is the card's append order, not the FSRS ``reps``. A
        # reset zeroes ``reps`` but keeps the logs, so the core's candidate
        # sequence can collide with an existing row. Allocate past the current
        # maximum while preserving the legacy sequence for truncated histories
        # whose ``reps`` is ahead of the stored logs.
        latest = self.latest_sequence(user_id, log.card_id)
        if latest is not None and latest + 1 > log.sequence:
            log = replace(log, sequence=latest + 1)
        try:
            self._session.execute(
                insert(review_logs).values(**review_log_to_values(log))
            )
        except IntegrityError as exc:
            columns = unique_conflict_columns(exc)
            if columns and "review_logs.log_id" in columns:
                raise DuplicateReview(log.id) from exc
            raise ValidationError(describe(exc)) from exc
        # The core review service saves the card before appending its log, so
        # the card-row sync cannot see this review yet. Refresh the derived
        # review columns after the log insert, inside the same transaction.
        self._browser_index.sync_review_stats(user_id, log.card_id)
        # Keep the exact statistics projection in the same transaction.
        record_statistics_log(self._session, user_id, log)
        if self._undo_writer is not None:
            self._undo_writer.record(user_id, log)

    def latest_sequence(self, user_id: UserId, card_id: CardId) -> int | None:
        """Return the card's highest review-log sequence, or ``None``."""
        value = self._session.execute(
            select(func.max(review_logs.c.sequence)).where(
                review_logs.c.user_id == user_id,
                review_logs.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        return None if value is None else int(value)

    def get(self, user_id: UserId, log_id: ReviewLogId) -> ReviewLog | None:
        row = self._session.execute(
            select(review_logs).where(
                review_logs.c.user_id == user_id,
                review_logs.c.log_id == log_id,
            )
        ).mappings().first()
        return review_log_from_row(row) if row is not None else None

    def has_log_for_card_on_day(
        self,
        user_id: UserId,
        card_id: CardId,
        study_day: StudyDay,
        *,
        exclude_log_id: ReviewLogId | None = None,
    ) -> bool:
        conditions: list[ColumnElement[bool]] = [
            review_logs.c.user_id == user_id,
            review_logs.c.card_id == card_id,
            review_logs.c.study_day == study_day.value,
        ]
        if exclude_log_id is not None:
            conditions.append(review_logs.c.log_id != exclude_log_id)
        return (
            self._session.execute(
                select(review_logs.c.log_id).where(*conditions).limit(1)
            ).first()
            is not None
        )

    def _cursor_sequence(
        self,
        user_id: UserId,
        after: tuple[datetime, ReviewLogId],
        *,
        card_id: CardId | None = None,
    ) -> int | None:
        """Return the cursor log's sequence, or ``None`` when the row is gone."""

        statement = select(review_logs.c.sequence).where(
            review_logs.c.user_id == user_id,
            review_logs.c.log_id == after[1],
        )
        if card_id is not None:
            statement = statement.where(review_logs.c.card_id == card_id)
        return self._session.execute(statement).scalar_one_or_none()

    def _current_episode(
        self,
        user_id: UserId,
        card_id: CardId,
        *,
        ascending: bool,
    ) -> tuple[ReviewLog, ...]:
        """Return the logs after the card's most recent reset boundary.

        A reset returns the card to NEW while its prior logs stay in place, so
        the first log after a reset has ``state_before`` NEW and at least one
        predecessor. Replaying the current episode is what makes full-history
        rescheduling valid after a reset; display, export, and statistics still
        read every log.
        """

        rows = self._session.execute(
            select(review_logs)
            .where(
                review_logs.c.user_id == user_id,
                review_logs.c.card_id == card_id,
            )
            .order_by(*review_log_order(ascending=True))
        ).mappings()
        logs = tuple(review_log_from_row(row) for row in rows)
        start = 0
        for index in range(1, len(logs)):
            if logs[index].state_before is State.NEW:
                start = index
        episode = logs[start:]
        return episode if ascending else tuple(reversed(episode))

    def list_for_card(
        self,
        user_id: UserId,
        card_id: CardId,
        *,
        ascending: bool = True,
        limit: int | None = None,
        after: tuple[datetime, ReviewLogId] | None = None,
    ) -> Sequence[ReviewLog]:
        if limit is not None and limit <= 0:
            return ()
        if self._current_episode_only and after is None:
            episode = self._current_episode(user_id, card_id, ascending=ascending)
            return episode if limit is None else episode[:limit]
        conditions: list[ColumnElement[bool]] = [
            review_logs.c.user_id == user_id,
            review_logs.c.card_id == card_id,
        ]
        if after is not None:
            cursor_sequence = self._cursor_sequence(user_id, after, card_id=card_id)
            if cursor_sequence is None:
                # The cursor row was deleted (an undo can race a paged read).
                # Keep the legacy boundary rather than returning no rows.
                conditions.append(
                    _cursor_after_due(
                        after,
                        review_logs.c.review_time,
                        review_logs.c.log_id,
                        descending=not ascending,
                    )
                )
            else:
                conditions.append(
                    _cursor_after_review(
                        review_logs.c.review_time,
                        review_logs.c.sequence,
                        review_logs.c.log_id,
                        cursor_time=after[0],
                        cursor_sequence=cursor_sequence,
                        cursor_id=after[1],
                        ascending=ascending,
                    )
                )
        statement = (
            select(review_logs)
            .where(*conditions)
            .order_by(*review_log_order(ascending=ascending))
        )
        if limit is not None:
            statement = statement.limit(limit)
        rows = self._session.execute(statement).mappings()
        return tuple(review_log_from_row(row) for row in rows)

    def list_for_user(
        self,
        user_id: UserId,
        *,
        start_utc: datetime | None = None,
        end_utc: datetime | None = None,
        preset_ids: Collection[PresetId] | None = None,
        states_before: Collection[State] | None = None,
        limit: int | None = None,
        after: tuple[datetime, ReviewLogId] | None = None,
    ) -> Sequence[ReviewLog]:
        if limit is not None and limit <= 0:
            return ()
        if preset_ids is not None and not preset_ids:
            return ()
        if states_before is not None and not states_before:
            return ()
        conditions: list[ColumnElement[bool]] = [review_logs.c.user_id == user_id]
        if start_utc is not None:
            conditions.append(review_logs.c.review_time >= start_utc)
        if end_utc is not None:
            conditions.append(review_logs.c.review_time < end_utc)
        if preset_ids is not None:
            conditions.append(review_logs.c.preset_id.in_(list(preset_ids)))
        if states_before is not None:
            conditions.append(
                review_logs.c.state_before.in_(_state_values(states_before))
            )
        if after is not None:
            cursor_sequence = self._cursor_sequence(user_id, after)
            if cursor_sequence is None:
                # The cursor row was deleted; keep the legacy boundary.
                conditions.append(
                    _cursor_after_due(
                        after,
                        review_logs.c.review_time,
                        review_logs.c.log_id,
                    )
                )
            else:
                conditions.append(
                    _cursor_after_review(
                        review_logs.c.review_time,
                        review_logs.c.sequence,
                        review_logs.c.log_id,
                        cursor_time=after[0],
                        cursor_sequence=cursor_sequence,
                        cursor_id=after[1],
                        ascending=True,
                    )
                )
        statement = (
            select(review_logs)
            .where(*conditions)
            .order_by(*review_log_order())
        )
        if limit is not None:
            statement = statement.limit(limit)
        rows = self._session.execute(statement).mappings()
        return tuple(review_log_from_row(row) for row in rows)

    def count_new_introduced(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId,
        study_day: StudyDay,
    ) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(
                    review_logs.c.user_id == user_id,
                    review_logs.c.preset_id == preset_id,
                    review_logs.c.state_before == int(State.NEW),
                    review_logs.c.study_day == study_day.value,
                )
            ).scalar_one()
        )

    def count_reviews(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId,
        study_day: StudyDay,
    ) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(
                    review_logs.c.user_id == user_id,
                    review_logs.c.preset_id == preset_id,
                    review_logs.c.state_before == int(State.REVIEW),
                    review_logs.c.study_day == study_day.value,
                )
            ).scalar_one()
        )

    def _tagged_session_log(self) -> Any:
        # Session slice extension point (ADR 0018): normal/weighted claims exclude
        # logs tagged ``ahead``/``filtered`` through ``review_session_items``.
        # The import is local so the fsrs adapter's model module does not depend on
        # the session module at import time.
        from fsrs_cards_api.infrastructure.sessions.models import review_session_items

        return exists().where(
            review_session_items.c.user_id == review_logs.c.user_id,
            review_session_items.c.log_id == review_logs.c.log_id,
            review_session_items.c.source_kind.in_(("ahead", "filtered")),
        )

    def _count_slot_logs(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId,
        state: State,
        study_day: StudyDay,
    ) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(
                    review_logs.c.user_id == user_id,
                    review_logs.c.preset_id == preset_id,
                    review_logs.c.state_before == int(state),
                    review_logs.c.study_day == study_day.value,
                    ~self._tagged_session_log(),
                )
            ).scalar_one()
        )

    def _deck_log_join(self) -> tuple[Any, Any]:
        """The current card -> note -> deck mapping used for per-deck counts."""
        from fsrs_cards_api.infrastructure.content.models import (
            card_definitions,
            notes,
        )

        return card_definitions, notes

    def _count_slot_logs_by_deck(
        self,
        user_id: UserId,
        *,
        deck_id: UUID,
        state: State,
        study_day: StudyDay,
    ) -> int:
        card_definitions, notes = self._deck_log_join()
        return int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .join(
                    card_definitions,
                    and_(
                        card_definitions.c.user_id == review_logs.c.user_id,
                        card_definitions.c.fsrs_card_id
                        == review_logs.c.card_id,
                    ),
                )
                .join(
                    notes,
                    and_(
                        notes.c.user_id == card_definitions.c.user_id,
                        notes.c.note_id == card_definitions.c.note_id,
                    ),
                )
                .where(
                    review_logs.c.user_id == user_id,
                    review_logs.c.state_before == int(state),
                    review_logs.c.study_day == study_day.value,
                    notes.c.deck_id == deck_id,
                    ~self._tagged_session_log(),
                )
            ).scalar_one()
        )

    def count_daily_slots_by_deck(
        self,
        user_id: UserId,
        *,
        study_day: StudyDay,
        deck_ids: Collection[UUID],
    ) -> Mapping[UUID, tuple[int, int]]:
        """Today's NEW/REVIEW log counts per deck, excluding ahead/filtered."""
        wanted = tuple(dict.fromkeys(deck_ids))
        if not wanted:
            return {}
        card_definitions, notes = self._deck_log_join()
        new_state = int(State.NEW)
        review_state = int(State.REVIEW)
        rows = self._session.execute(
            select(
                notes.c.deck_id,
                func.sum(
                    case((review_logs.c.state_before == new_state, 1), else_=0)
                ),
                func.sum(
                    case((review_logs.c.state_before == review_state, 1), else_=0)
                ),
            )
            .select_from(review_logs)
            .join(
                card_definitions,
                and_(
                    card_definitions.c.user_id == review_logs.c.user_id,
                    card_definitions.c.fsrs_card_id == review_logs.c.card_id,
                ),
            )
            .join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
            .where(
                review_logs.c.user_id == user_id,
                review_logs.c.study_day == study_day.value,
                review_logs.c.state_before.in_((new_state, review_state)),
                notes.c.deck_id.in_(wanted),
                ~self._tagged_session_log(),
            )
            .group_by(notes.c.deck_id)
        ).all()
        return {
            deck_id: (int(new_used), int(review_used))
            for deck_id, new_used, review_used in rows
        }

    def claim_daily_slot(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId,
        kind: DailySlotKind,
        study_day: StudyDay,
        limit: int,
    ) -> bool:
        if self._bypass_claims:
            return True
        bind = self._session.get_bind()
        if bind.dialect.name == "postgresql":
            # Serialize claims per user on PostgreSQL; SQLite relies on
            # BEGIN IMMEDIATE for the same guarantee.
            self._session.execute(
                select(user_settings.c.user_id)
                .where(user_settings.c.user_id == user_id)
                .with_for_update()
            )
        state = State.NEW if kind is DailySlotKind.NEW else State.REVIEW
        claim = self._daily_claim
        if claim is not None and claim.study_day != study_day:
            raise ApiError(
                409,
                "daily_limit_claim_mismatch",
                "The study day changed during the review; retry the grade.",
            )
        if claim is not None:
            # The deck's own limit supersedes the preset limit the core passed;
            # subtree pools from "limits start from top" also apply.
            pool_deck_ids = {
                deck_id
                for pool in claim.pools
                for deck_id in pool.deck_ids
            }
            counts = self.count_daily_slots_by_deck(
                user_id,
                study_day=study_day,
                deck_ids=tuple(pool_deck_ids | {claim.deck_id}),
            )
            index = 0 if kind is DailySlotKind.NEW else 1
            key: SlotKey = (user_id, claim.deck_id, kind, study_day)
            used = counts.get(claim.deck_id, (0, 0))[index]
            reserved = self._reservations.get(key, 0)
            effective_limit = (
                claim.new_per_day
                if kind is DailySlotKind.NEW
                else claim.reviews_per_day
            )
            effective_limit = max(0, effective_limit)
            if used + reserved >= effective_limit:
                # Raise from the adapter so the error reports the deck/today
                # limit rather than the preset limit supplied by the core.
                raise DailyLimitExceeded(
                    kind.value,
                    effective_limit,
                    used + reserved,
                )
            for pool in claim.pools:
                pool_used = sum(
                    counts.get(deck_id, (0, 0))[index]
                    for deck_id in pool.deck_ids
                )
                pool_reserved = sum(
                    self._reservations.get(
                        (user_id, deck_id, kind, study_day),
                        0,
                    )
                    for deck_id in pool.deck_ids
                )
                pool_limit = (
                    pool.new_per_day
                    if kind is DailySlotKind.NEW
                    else pool.reviews_per_day
                )
                pool_limit = max(0, pool_limit)
                if pool_used + pool_reserved >= pool_limit:
                    raise DailyLimitExceeded(
                        kind.value,
                        pool_limit,
                        pool_used + pool_reserved,
                    )
            self._reservations[key] = reserved + 1
            return True
        key = (user_id, preset_id, kind, study_day)
        used = self._count_slot_logs(
            user_id,
            preset_id=preset_id,
            state=state,
            study_day=study_day,
        )
        reserved = self._reservations.get(key, 0)
        if used + reserved >= limit:
            return False
        self._reservations[key] = reserved + 1
        return True

    def retention_counts(
        self,
        user_id: UserId,
        *,
        preset_ids: Collection[PresetId] | None = None,
        from_day: StudyDay,
        to_day: StudyDay,
        include_learning: bool = False,
    ) -> RatingCounts:
        conditions = _stats_conditions(
            user_id,
            preset_ids=preset_ids,
            from_day=from_day,
            to_day=to_day,
        )
        if not include_learning:
            conditions.append(review_logs.c.state_before == int(State.REVIEW))
        rows = self._session.execute(
            select(review_logs.c.rating, func.count())
            .where(*conditions)
            .group_by(review_logs.c.rating)
        ).all()
        counts: dict[int, int] = {int(rating): int(total) for rating, total in rows}
        return RatingCounts(
            again=counts.get(int(Rating.AGAIN), 0),
            hard=counts.get(int(Rating.HARD), 0),
            good=counts.get(int(Rating.GOOD), 0),
            easy=counts.get(int(Rating.EASY), 0),
        )

    def count_by_day(
        self,
        user_id: UserId,
        *,
        preset_ids: Collection[PresetId] | None = None,
        from_day: StudyDay,
        to_day: StudyDay,
    ) -> Mapping[StudyDay, int]:
        conditions = _stats_conditions(
            user_id,
            preset_ids=preset_ids,
            from_day=from_day,
            to_day=to_day,
        )
        rows = self._session.execute(
            select(review_logs.c.study_day, func.count())
            .where(*conditions)
            .group_by(review_logs.c.study_day)
        ).all()
        return dict(
            sorted(
                (StudyDay(day), int(total)) for day, total in rows
            )
        )

    def duration_ms_by_day(
        self,
        user_id: UserId,
        *,
        preset_ids: Collection[PresetId] | None = None,
        from_day: StudyDay,
        to_day: StudyDay,
    ) -> Mapping[StudyDay, int]:
        conditions = _stats_conditions(
            user_id,
            preset_ids=preset_ids,
            from_day=from_day,
            to_day=to_day,
        )
        rows = self._session.execute(
            select(
                review_logs.c.study_day,
                func.coalesce(func.sum(review_logs.c.duration_ms), 0),
            )
            .where(*conditions)
            .group_by(review_logs.c.study_day)
        ).all()
        return dict(
            sorted(
                (StudyDay(day), int(total)) for day, total in rows
            )
        )

    def interval_histogram(
        self,
        user_id: UserId,
        *,
        preset_ids: Collection[PresetId] | None = None,
        from_day: StudyDay,
        to_day: StudyDay,
        edges_days: Sequence[int],
    ) -> Mapping[tuple[int, int], int]:
        if not edges_days or list(edges_days) != sorted(set(edges_days)):
            raise ValidationError(
                "edges_days must be a sorted, unique, non-empty sequence"
            )
        conditions = _stats_conditions(
            user_id,
            preset_ids=preset_ids,
            from_day=from_day,
            to_day=to_day,
        )
        conditions.append(review_logs.c.scheduled_interval_days > 0)
        rows = self._session.execute(
            select(review_logs.c.scheduled_interval_days).where(*conditions)
        ).scalars()
        bins: dict[tuple[int, int], int] = {}
        for interval in rows:
            key = _bin_interval(int(interval), edges_days)
            bins[key] = bins.get(key, 0) + 1
        return dict(sorted(bins.items()))

    def lapse_counts(
        self,
        user_id: UserId,
        *,
        preset_ids: Collection[PresetId] | None = None,
        from_day: StudyDay,
        to_day: StudyDay,
    ) -> LapseCounts:
        conditions = _stats_conditions(
            user_id,
            preset_ids=preset_ids,
            from_day=from_day,
            to_day=to_day,
        )
        conditions.append(review_logs.c.state_before == int(State.REVIEW))
        reviews = int(
            self._session.execute(
                select(func.count()).select_from(review_logs).where(*conditions)
            ).scalar_one()
        )
        lapses = int(
            self._session.execute(
                select(func.count())
                .select_from(review_logs)
                .where(*conditions, review_logs.c.rating == int(Rating.AGAIN))
            ).scalar_one()
        )
        return LapseCounts(reviews=reviews, lapses=lapses)


class SqlPresetRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, preset_id: PresetId) -> SchedulingPreset | None:
        row = self._session.execute(
            select(presets).where(
                presets.c.user_id == user_id,
                presets.c.preset_id == preset_id,
            )
        ).mappings().first()
        return preset_from_row(row) if row is not None else None

    def list_for_user(self, user_id: UserId) -> Sequence[SchedulingPreset]:
        rows = self._session.execute(
            select(presets)
            .where(presets.c.user_id == user_id)
            .order_by(presets.c.created_at, presets.c.preset_id)
        ).mappings()
        return tuple(preset_from_row(row) for row in rows)

    def add(self, user_id: UserId, preset: SchedulingPreset) -> None:
        if preset.user_id != user_id:
            raise ValidationError("preset does not belong to this user")
        existing = self._session.execute(
            select(presets.c.preset_id).where(presets.c.preset_id == preset.id)
        ).scalar_one_or_none()
        if existing is not None:
            raise ValidationError(f"preset already exists: {preset.id}")
        try:
            self._session.execute(
                insert(presets).values(**preset_to_values(preset))
            )
        except IntegrityError as exc:
            raise ValidationError(describe(exc)) from exc

    def save(
        self,
        user_id: UserId,
        preset: SchedulingPreset,
        *,
        expected_version: int,
    ) -> SchedulingPreset:
        existing = self.get(user_id, preset.id)
        if existing is None:
            raise PresetNotFound(preset.id)
        if preset.user_id != user_id:
            raise ValidationError("preset does not belong to this user")
        if existing.version != expected_version:
            raise ConcurrencyConflict(expected_version, existing.version)

        saved = replace(preset, version=expected_version + 1)
        updated_rows = _execute_update(
            self._session,
            update(presets)
            .where(
                presets.c.preset_id == preset.id,
                presets.c.user_id == user_id,
                presets.c.version == expected_version,
            )
            .values(**preset_to_values(saved)),
        )
        if updated_rows != 1:
            current = self.get(user_id, preset.id)
            actual = current.version if current is not None else -1
            raise ConcurrencyConflict(expected_version, actual)
        return saved

    def delete(self, user_id: UserId, preset_id: PresetId, *, expected_version: int) -> None:
        existing = self.get(user_id, preset_id)
        if existing is None:
            raise PresetNotFound(preset_id)
        if existing.version != expected_version:
            raise ConcurrencyConflict(expected_version, existing.version)
        referenced = int(
            self._session.execute(
                select(func.count())
                .select_from(cards)
                .where(
                    cards.c.user_id == user_id,
                    cards.c.preset_id == preset_id,
                )
            ).scalar_one()
        )
        if referenced:
            raise PresetInUse(preset_id, referenced)
        try:
            self._session.execute(
                delete(presets).where(
                    presets.c.user_id == user_id,
                    presets.c.preset_id == preset_id,
                )
            )
        except IntegrityError as exc:
            raise ValidationError(describe(exc)) from exc


class SqlUserSettingsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId) -> UserSettings | None:
        row = self._session.execute(
            select(user_settings).where(user_settings.c.user_id == user_id)
        ).mappings().first()
        return settings_from_row(row) if row is not None else None

    def _require_preset(self, settings: UserSettings) -> None:
        if settings.default_preset_id is None:
            return
        found = self._session.execute(
            select(presets.c.preset_id).where(
                presets.c.user_id == settings.user_id,
                presets.c.preset_id == settings.default_preset_id,
            )
        ).scalar_one_or_none()
        if found is None:
            raise PresetNotFound(settings.default_preset_id)

    def save(self, settings: UserSettings, *, expected_version: int) -> UserSettings:
        self._require_preset(settings)
        existing = self.get(settings.user_id)
        if existing is None:
            if expected_version != 0:
                raise ConcurrencyConflict(expected_version, 0)
            saved = replace(settings, version=1)
            try:
                self._session.execute(
                    insert(user_settings).values(**settings_to_values(saved))
                )
            except IntegrityError as exc:
                raise ValidationError(describe(exc)) from exc
            return saved

        if existing.version != expected_version:
            raise ConcurrencyConflict(expected_version, existing.version)
        saved = replace(settings, version=expected_version + 1)
        updated_rows = _execute_update(
            self._session,
            update(user_settings)
            .where(
                user_settings.c.user_id == settings.user_id,
                user_settings.c.version == expected_version,
            )
            .values(**settings_to_values(saved)),
        )
        if updated_rows != 1:
            current = self.get(settings.user_id)
            actual = current.version if current is not None else -1
            raise ConcurrencyConflict(expected_version, actual)
        return saved
