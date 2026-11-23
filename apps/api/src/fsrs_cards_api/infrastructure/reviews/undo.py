"""Record the small pre-review snapshot that makes one-step undo possible.

The review log already carries the card's state, step, stability, difficulty,
reps, and (via ``sequence``) the lapse transition. It does not carry the card's
previous ``due`` or ``last_review``. This writer observes the card row the core
review service is about to overwrite and the log it appends in the same
transaction, and stores just those two values. A newer review of the same card
replaces the row, because only the card's latest review is undoable.
"""

from __future__ import annotations

from fsrs_core.domain.card import Card
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId
from sqlalchemy import delete, insert
from sqlalchemy.orm import Session

from .models import review_undo_snapshots


def _close(left: float | None, right: float | None) -> bool:
    if left is None or right is None:
        return left is None and right is None
    return abs(left - right) <= 1e-9


class ReviewUndoSnapshotWriter:
    """Session-scoped collaborator shared by the card and log repositories."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._pending: dict[CardId, Card] = {}

    def capture(self, user_id: UserId, card: Card) -> None:
        if card.user_id != user_id:
            return
        self._pending[card.id] = card

    def record(self, user_id: UserId, log: ReviewLog) -> None:
        card = self._pending.pop(log.card_id, None)
        if card is None or card.user_id != user_id:
            return
        # The captured row belongs to the same transaction as this log only
        # when every pre-review value agrees. ``sequence`` is the append order
        # and can exceed ``reps`` after a reset, so the counter is not compared
        # to it; the state relation still rejects a cross-episode capture.
        if (
            card.state is not log.state_before
            or card.step != log.step_before
            or not _close(card.stability, log.stability_before)
            or not _close(card.difficulty, log.difficulty_before)
            or (log.state_before is State.NEW and card.reps != 0)
            or (log.state_before is not State.NEW and card.reps < 1)
        ):
            return
        self._session.execute(
            delete(review_undo_snapshots).where(
                review_undo_snapshots.c.user_id == user_id,
                review_undo_snapshots.c.card_id == card.id,
            )
        )
        self._session.execute(
            insert(review_undo_snapshots).values(
                log_id=log.id,
                user_id=user_id,
                card_id=card.id,
                due_before=card.due,
                last_review_before=card.last_review,
                leech_action=None,
                created_at=log.created_at,
            )
        )

    def clear(self) -> None:
        self._pending.clear()
