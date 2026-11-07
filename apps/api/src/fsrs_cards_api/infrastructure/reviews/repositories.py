"""SQL repository for multiple-choice presentations."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.reviews.errors import PresentationConflict
from fsrs_cards_api.modules.reviews.models import (
    PresentationOptionRecord,
    PresentationRecord,
)

from .mappers import presentation_from_row, presentation_to_values
from .models import card_presentation_options, card_presentations


def _execute_update(session: Session, statement: Any) -> int:
    result = session.execute(statement)
    return int(cast(CursorResult[Any], result).rowcount)


class SqlPresentationRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _options(self, presentation_id: UUID) -> tuple[PresentationOptionRecord, ...]:
        rows = self._session.execute(
            select(
                card_presentation_options.c.option_id,
                card_presentation_options.c.display_position,
                card_presentation_options.c.text,
                card_presentation_options.c.is_correct,
                card_presentation_options.c.selected,
            )
            .where(card_presentation_options.c.presentation_id == presentation_id)
            .order_by(card_presentation_options.c.display_position)
        ).all()
        return tuple(
            PresentationOptionRecord(
                option_id=option_id,
                display_position=position,
                text=text,
                is_correct=is_correct,
                selected=bool(selected),
            )
            for option_id, position, text, is_correct, selected in rows
        )

    def add(self, user_id: UserId, record: PresentationRecord) -> None:
        if record.user_id != user_id:
            raise PresentationConflict("presentation does not belong to this user")
        try:
            self._session.execute(
                insert(card_presentations).values(**presentation_to_values(record))
            )
            for option in record.options:
                self._session.execute(
                    insert(card_presentation_options).values(
                        presentation_id=record.id,
                        option_id=option.option_id,
                        display_position=option.display_position,
                        text=option.text,
                        is_correct=option.is_correct,
                        selected=option.selected,
                    )
                )
        except IntegrityError as exc:
            raise PresentationConflict(
                "the presentation could not be stored"
            ) from exc

    def get(self, user_id: UserId, presentation_id: UUID) -> PresentationRecord | None:
        row = self._session.execute(
            select(card_presentations).where(
                card_presentations.c.user_id == user_id,
                card_presentations.c.presentation_id == presentation_id,
            )
        ).mappings().first()
        if row is None:
            return None
        return presentation_from_row(row, self._options(presentation_id))

    def previous_completed(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> PresentationRecord | None:
        row = self._session.execute(
            select(card_presentations)
            .where(
                card_presentations.c.user_id == user_id,
                card_presentations.c.card_id == card_id,
                card_presentations.c.answered_at.is_not(None),
            )
            .order_by(
                card_presentations.c.answered_at.desc(),
                card_presentations.c.created_at.desc(),
            )
            .limit(1)
        ).mappings().first()
        if row is None:
            return None
        presentation_id = row["presentation_id"]
        return presentation_from_row(row, self._options(presentation_id))

    def answer(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        selected_option_id: UUID | None,
        is_correct: bool,
        answered_at: datetime,
    ) -> bool:
        updated = _execute_update(
            self._session,
            update(card_presentations)
            .where(
                card_presentations.c.user_id == user_id,
                card_presentations.c.presentation_id == presentation_id,
                card_presentations.c.answered_at.is_(None),
            )
            .values(
                selected_option_id=selected_option_id,
                is_correct=is_correct,
                answered_at=answered_at,
            ),
        )
        return updated == 1

    def mark_selected(
        self,
        presentation_id: UUID,
        *,
        selected_option_ids: Sequence[UUID],
    ) -> None:
        """Record the chosen option set on the presentation snapshot."""
        self._session.execute(
            update(card_presentation_options)
            .where(
                card_presentation_options.c.presentation_id == presentation_id,
            )
            .values(selected=False)
        )
        if selected_option_ids:
            self._session.execute(
                update(card_presentation_options)
                .where(
                    card_presentation_options.c.presentation_id == presentation_id,
                    card_presentation_options.c.option_id.in_(selected_option_ids),
                )
                .values(selected=True)
            )

    def link_review_log(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        log_id: UUID,
        linked_at: datetime,
    ) -> bool:
        row = self._session.execute(
            select(
                card_presentations.c.presentation_id,
                card_presentations.c.review_log_id,
            ).where(
                card_presentations.c.user_id == user_id,
                card_presentations.c.presentation_id == presentation_id,
            )
        ).first()
        if row is None:
            return False
        current = row[1]
        if current == log_id:
            return True
        updated = _execute_update(
            self._session,
            update(card_presentations)
            .where(
                card_presentations.c.user_id == user_id,
                card_presentations.c.presentation_id == presentation_id,
                card_presentations.c.review_log_id.is_(None),
            )
            .values(review_log_id=log_id)
        )
        return updated == 1
