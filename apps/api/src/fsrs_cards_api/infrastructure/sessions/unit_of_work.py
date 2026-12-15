"""Session unit of work spanning session rows and the fsrs_core store."""

from __future__ import annotations

from typing import Self

from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)
from fsrs_core.ports.unit_of_work import UnitOfWork, UnitOfWorkFactory
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.browser_index import (
    discard_browser_index_changes,
    flush_browser_index,
)
from fsrs_cards_api.infrastructure.content.repositories import (
    SqlCardDefinitionRepository,
    SqlCardSkipRepository,
    SqlCardSuspensionRepository,
    SqlDeckRepository,
    SqlImportanceRepository,
    SqlNoteRepository,
    SqlPresetOptionsRepository,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.repositories import (
    SqlCardRepository,
    SqlPresetRepository,
    SqlReviewLogRepository,
    SqlUserSettingsRepository,
)
from fsrs_cards_api.infrastructure.reviews.repositories import (
    SqlPresentationRepository,
    SqlReviewUndoRepository,
)
from fsrs_cards_api.infrastructure.reviews.undo import ReviewUndoSnapshotWriter
from fsrs_cards_api.modules.content.daily_limits import DailyLimitClaim
from fsrs_cards_api.modules.content.ports import (
    CardDefinitionRepository,
    CardSkipRepository,
    DeckRepository,
    ImportanceRepository,
    NoteRepository,
    PresetOptionsRepository,
)
from fsrs_cards_api.modules.reviews.ports import ReviewUndoRepository
from fsrs_cards_api.modules.sessions.ports import (
    PresentationLinkRepository,
    SessionCardRepository,
    SessionCommitHook,
    SessionItemRepository,
    SessionRepository,
)

from .repositories import SqlSessionItemRepository, SqlSessionRepository


class SqlSessionUnitOfWork:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        before_commit: SessionCommitHook | None = None,
        bypass_claims: bool = False,
        daily_claim: DailyLimitClaim | None = None,
    ) -> None:
        self._session = session_factory()
        self._finished = False
        self._before_commit = before_commit
        self._hook_done = False
        self._undo_writer = ReviewUndoSnapshotWriter(self._session)

        self.sessions: SessionRepository = SqlSessionRepository(self._session)
        self.session_items: SessionItemRepository = SqlSessionItemRepository(
            self._session
        )
        self.presentation_links: PresentationLinkRepository = (
            SqlPresentationRepository(self._session)
        )
        card_repository = SqlCardRepository(
            self._session,
            undo_writer=self._undo_writer,
        )
        self.cards: CardRepository = card_repository
        self.session_cards: SessionCardRepository = card_repository
        self.presets: PresetRepository = SqlPresetRepository(self._session)
        self.preset_options: PresetOptionsRepository = SqlPresetOptionsRepository(
            self._session
        )
        self.settings: UserSettingsRepository = SqlUserSettingsRepository(self._session)
        self.review_logs: ReviewLogRepository = SqlReviewLogRepository(
            self._session,
            bypass_claims=bypass_claims,
            undo_writer=self._undo_writer,
            daily_claim=daily_claim,
        )
        self.importances: ImportanceRepository = SqlImportanceRepository(
            self._session
        )
        self.card_suspensions = SqlCardSuspensionRepository(self._session)
        self.skips: CardSkipRepository = SqlCardSkipRepository(self._session)
        self.notes: NoteRepository = SqlNoteRepository(self._session)
        self.undo: ReviewUndoRepository = SqlReviewUndoRepository(self._session)
        self.decks: DeckRepository = SqlDeckRepository(self._session)
        self.card_definitions: CardDefinitionRepository = (
            SqlCardDefinitionRepository(self._session)
        )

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
        if self._before_commit is not None and not self._hook_done:
            self._before_commit(self)
            self._hook_done = True
        flush_browser_index(self._session)
        self._session.commit()
        self._finished = True

    def rollback(self) -> None:
        discard_browser_index_changes(self._session)
        self._undo_writer.clear()
        self._session.rollback()
        self._finished = False
        self._hook_done = False


class SqlSessionUnitOfWorkFactory:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __call__(self) -> SqlSessionUnitOfWork:
        return SqlSessionUnitOfWork(self._session_factory)


class HookedSessionUnitOfWorkFactory:
    """One-shot factory whose commit hook tags a session item atomically."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        hook: SessionCommitHook,
        *,
        bypass_claims: bool = False,
        daily_claim: DailyLimitClaim | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._hook = hook
        self._bypass_claims = bypass_claims
        self._daily_claim = daily_claim

    def __call__(self) -> UnitOfWork:
        return SqlSessionUnitOfWork(
            self._session_factory,
            before_commit=self._hook,
            bypass_claims=self._bypass_claims,
            daily_claim=self._daily_claim,
        )


class SqlSessionReviewFactory:
    """Create one-shot hooked factories for atomic review submission."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def with_hook(
        self,
        hook: SessionCommitHook,
        *,
        bypass_claims: bool = False,
        daily_claim: DailyLimitClaim | None = None,
    ) -> UnitOfWorkFactory:
        return HookedSessionUnitOfWorkFactory(
            self._session_factory,
            hook,
            bypass_claims=bypass_claims,
            daily_claim=daily_claim,
        )
