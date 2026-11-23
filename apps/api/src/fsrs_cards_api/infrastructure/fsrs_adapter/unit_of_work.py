"""One transaction per unit of work, backed by a SQLAlchemy session.

The session factory comes from an engine configured for SQLite: every
transaction starts with ``BEGIN IMMEDIATE``, so a read-then-write sequence such
as a daily-slot claim cannot race another writer.
"""

from __future__ import annotations

from typing import Self

from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)
from fsrs_core.ports.unit_of_work import UnitOfWork
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.browser_index import (
    discard_browser_index_changes,
    flush_browser_index,
)
from fsrs_cards_api.infrastructure.reviews.undo import ReviewUndoSnapshotWriter

from .repositories import (
    SqlCardRepository,
    SqlPresetRepository,
    SqlReviewLogRepository,
    SqlUserSettingsRepository,
)


class SqlUnitOfWork:
    """A transaction-bound unit of work.

    ``commit`` persists every repository write atomically. Leaving the context
    without committing rolls the transaction back and closes the session.
    """

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        current_episode_only: bool = False,
    ) -> None:
        self._session = session_factory()
        self._finished = False
        self._undo_writer = ReviewUndoSnapshotWriter(self._session)
        self.cards: CardRepository = SqlCardRepository(
            self._session,
            undo_writer=self._undo_writer,
        )
        self.review_logs: ReviewLogRepository = SqlReviewLogRepository(
            self._session,
            undo_writer=self._undo_writer,
            current_episode_only=current_episode_only,
        )
        self.presets: PresetRepository = SqlPresetRepository(self._session)
        self.settings: UserSettingsRepository = SqlUserSettingsRepository(self._session)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        try:
            if not self._finished:
                self._session.rollback()
        finally:
            self._session.close()
            self._finished = True

    def commit(self) -> None:
        flush_browser_index(self._session)
        self._session.commit()
        self._finished = True

    def rollback(self) -> None:
        discard_browser_index_changes(self._session)
        self._undo_writer.clear()
        self._session.rollback()
        self._finished = False


class SqlUnitOfWorkFactory:
    """Callable factory implementing ``fsrs_core.ports.UnitOfWorkFactory``."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        current_episode_only: bool = False,
    ) -> None:
        self._session_factory = session_factory
        self._current_episode_only = current_episode_only

    def __call__(self) -> UnitOfWork:
        return SqlUnitOfWork(
            self._session_factory,
            current_episode_only=self._current_episode_only,
        )
