"""SQL repositories for review sessions and session items."""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.fsrs_adapter.errors import (
    describe,
    mentions_constraint,
    unique_conflict_columns,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs
from fsrs_cards_api.modules.sessions.errors import SessionConflict
from fsrs_cards_api.modules.sessions.models import (
    ReviewSession,
    SessionCounts,
    SessionItem,
)

from .mappers import item_from_row, item_to_values, session_from_row, session_to_values
from .models import review_session_items, review_sessions


def _execute_update(session: Session, statement: Any) -> int:
    result = session.execute(statement)
    return int(cast(CursorResult[Any], result).rowcount)


class SqlSessionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        include_deleted: bool = False,
        for_update: bool = False,
    ) -> ReviewSession | None:
        conditions = [
            review_sessions.c.user_id == user_id,
            review_sessions.c.session_id == session_id,
        ]
        if not include_deleted:
            conditions.append(review_sessions.c.deleted_at.is_(None))
        statement = select(review_sessions).where(*conditions)
        if for_update:
            # PostgreSQL serializes restore/purge; SQLite already serializes
            # writes and ignores FOR UPDATE.
            statement = statement.with_for_update()
        row = self._session.execute(statement).mappings().first()
        return session_from_row(row) if row is not None else None

    def get_active(self, user_id: UserId) -> ReviewSession | None:
        row = self._session.execute(
            select(review_sessions).where(
                review_sessions.c.user_id == user_id,
                review_sessions.c.status == "active",
                review_sessions.c.deleted_at.is_(None),
            )
        ).mappings().first()
        return session_from_row(row) if row is not None else None

    def exists_after(
        self,
        user_id: UserId,
        *,
        created_at: datetime,
        exclude_session_id: UUID,
    ) -> bool:
        found = self._session.execute(
            select(review_sessions.c.session_id)
            .where(
                review_sessions.c.user_id == user_id,
                review_sessions.c.deleted_at.is_(None),
                review_sessions.c.created_at > created_at,
                review_sessions.c.session_id != exclude_session_id,
            )
            .limit(1)
        ).scalar_one_or_none()
        return found is not None

    def list_for_user(
        self,
        user_id: UserId,
        *,
        limit: int,
        deleted: bool = False,
    ) -> Sequence[ReviewSession]:
        if limit <= 0:
            return ()
        conditions = [review_sessions.c.user_id == user_id]
        order: tuple[Any, ...]
        if deleted:
            conditions.append(review_sessions.c.deleted_at.is_not(None))
            order = (
                review_sessions.c.deleted_at.desc(),
                review_sessions.c.created_at.desc(),
            )
        else:
            conditions.append(review_sessions.c.deleted_at.is_(None))
            order = (review_sessions.c.created_at.desc(),)
        rows = self._session.execute(
            select(review_sessions)
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
        ).mappings()
        return tuple(session_from_row(row) for row in rows)

    def add(self, user_id: UserId, session: ReviewSession) -> None:
        if session.user_id != user_id:
            raise SessionConflict("session does not belong to this user")
        try:
            self._session.execute(
                insert(review_sessions).values(**session_to_values(session))
            )
        except IntegrityError as exc:
            columns = unique_conflict_columns(exc)
            if (
                (columns and "review_sessions.user_id" in columns)
                or mentions_constraint(exc, "uq_review_sessions_active_user")
            ):
                raise SessionConflict("another session is already active") from exc
            raise SessionConflict(describe(exc)) from exc

    def save(self, user_id: UserId, session: ReviewSession) -> None:
        if session.user_id != user_id:
            raise SessionConflict("session does not belong to this user")
        self._session.execute(
            update(review_sessions)
            .where(
                review_sessions.c.user_id == user_id,
                review_sessions.c.session_id == session.id,
            )
            .values(**session_to_values(session))
        )

    def purge(self, user_id: UserId, session_id: UUID) -> None:
        # Items carry the only RESTRICT reference to the session row. Review
        # logs stay untouched: purge removes the planned-card record only.
        self._session.execute(
            delete(review_session_items).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
            )
        )
        self._session.execute(
            delete(review_sessions).where(
                review_sessions.c.user_id == user_id,
                review_sessions.c.session_id == session_id,
            )
        )


class SqlSessionItemRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_session(
        self,
        user_id: UserId,
        session_id: UUID,
    ) -> Sequence[SessionItem]:
        rows = self._session.execute(
            select(review_session_items)
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
            )
            .order_by(review_session_items.c.ordinal)
        ).mappings()
        return tuple(item_from_row(row) for row in rows)

    def get(self, user_id: UserId, item_id: UUID) -> SessionItem | None:
        row = self._session.execute(
            select(review_session_items).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.item_id == item_id,
            )
        ).mappings().first()
        return item_from_row(row) if row is not None else None

    def find_for_card(
        self,
        user_id: UserId,
        session_id: UUID,
        card_id: CardId,
    ) -> SessionItem | None:
        row = self._session.execute(
            select(review_session_items).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
                review_session_items.c.card_id == card_id,
            )
        ).mappings().first()
        return item_from_row(row) if row is not None else None

    def find_by_log(
        self,
        user_id: UserId,
        log_id: ReviewLogId,
    ) -> SessionItem | None:
        row = self._session.execute(
            select(review_session_items).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.log_id == log_id,
            )
        ).mappings().first()
        return item_from_row(row) if row is not None else None

    def add_many(self, user_id: UserId, items: Sequence[SessionItem]) -> None:
        for item in items:
            if item.user_id != user_id:
                raise SessionConflict("session item does not belong to this user")
            try:
                self._session.execute(
                    insert(review_session_items).values(**item_to_values(item))
                )
            except IntegrityError as exc:
                raise SessionConflict(describe(exc)) from exc

    def set_ordinals(
        self,
        user_id: UserId,
        session_id: UUID,
        assignments: Sequence[tuple[UUID, int]],
    ) -> None:
        """Rewrite ordinals in two phases so the unique index never trips.

        Every row that survives a queue refresh must be present in
        ``assignments``; the caller reconciles first and deletes dropped rows
        before calling this.
        """
        if not assignments:
            return
        current = self._session.execute(
            select(func.max(review_session_items.c.ordinal)).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
            )
        ).scalar_one_or_none()
        offset = int(current or 0) + len(assignments) + 1
        item_ids = [item_id for item_id, _ in assignments]
        self._session.execute(
            update(review_session_items)
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
                review_session_items.c.item_id.in_(item_ids),
            )
            .values(ordinal=review_session_items.c.ordinal + offset)
        )
        for item_id, ordinal in assignments:
            self._session.execute(
                update(review_session_items)
                .where(
                    review_session_items.c.user_id == user_id,
                    review_session_items.c.session_id == session_id,
                    review_session_items.c.item_id == item_id,
                )
                .values(ordinal=ordinal)
            )

    def delete_planned(
        self,
        user_id: UserId,
        session_id: UUID,
        item_ids: Sequence[UUID],
    ) -> int:
        if not item_ids:
            return 0
        result = self._session.execute(
            delete(review_session_items).where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
                review_session_items.c.item_id.in_(item_ids),
                review_session_items.c.status == "planned",
            )
        )
        return int(cast(CursorResult[Any], result).rowcount)

    def mark_reviewed(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        log_id: ReviewLogId,
        reviewed_at: datetime,
    ) -> bool:
        updated = _execute_update(
            self._session,
            update(review_session_items)
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.item_id == item_id,
                review_session_items.c.status == "planned",
            )
            .values(
                status="reviewed",
                log_id=log_id,
                reviewed_at=reviewed_at,
                updated_at=reviewed_at,
            ),
        )
        return updated == 1

    def mark_skipped(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        updated_at: datetime,
    ) -> bool:
        updated = _execute_update(
            self._session,
            update(review_session_items)
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.item_id == item_id,
                review_session_items.c.status == "planned",
            )
            .values(status="skipped", updated_at=updated_at),
        )
        return updated == 1

    def revert_review(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        updated_at: datetime,
    ) -> bool:
        updated = _execute_update(
            self._session,
            update(review_session_items)
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.item_id == item_id,
                review_session_items.c.status == "reviewed",
            )
            .values(
                status="planned",
                log_id=None,
                reviewed_at=None,
                updated_at=updated_at,
            ),
        )
        return updated == 1

    def counts(self, user_id: UserId, session_id: UUID) -> SessionCounts:
        rows = self._session.execute(
            select(review_session_items.c.status, func.count())
            .where(
                review_session_items.c.user_id == user_id,
                review_session_items.c.session_id == session_id,
            )
            .group_by(review_session_items.c.status)
        ).all()
        counts = {status: int(total) for status, total in rows}
        return SessionCounts(
            planned=counts.get("planned", 0),
            reviewed=counts.get("reviewed", 0),
            skipped=counts.get("skipped", 0),
        )

    def breakdown(
        self,
        user_id: UserId,
        *,
        from_day: StudyDay,
        to_day: StudyDay,
        source_kinds: Collection[str] | None = None,
    ) -> Mapping[str, int]:
        # The item's study_day is the session's creation day; the review's
        # actual study day is stored on its log, so filter by the log.
        conditions = [
            review_session_items.c.user_id == user_id,
            review_session_items.c.status == "reviewed",
            review_logs.c.user_id == user_id,
            review_logs.c.study_day >= from_day.value,
            review_logs.c.study_day <= to_day.value,
        ]
        if source_kinds is not None:
            conditions.append(
                review_session_items.c.source_kind.in_(list(source_kinds))
            )
        rows = self._session.execute(
            select(
                review_session_items.c.source_kind,
                func.count(),
            )
            .join(
                review_logs,
                (review_logs.c.user_id == review_session_items.c.user_id)
                & (review_logs.c.log_id == review_session_items.c.log_id),
            )
            .where(*conditions)
            .group_by(review_session_items.c.source_kind)
        ).all()
        return {kind: int(total) for kind, total in rows}
