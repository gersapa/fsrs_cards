"""One transaction spanning content tables and the fsrs_core store.

A single SQLAlchemy session backs both repository sets, so creating a note and
its FSRS cards commits or rolls back together.
"""

from __future__ import annotations

from contextlib import AbstractContextManager
from typing import Self

from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.fsrs_adapter.repositories import (
    SqlCardRepository,
    SqlPresetRepository,
    SqlReviewLogRepository,
    SqlUserSettingsRepository,
)
from fsrs_cards_api.infrastructure.recycle_bin.repository import (
    SqlRecycleBinRepository,
)
from fsrs_cards_api.modules.content.ports import (
    BrowserRepository,
    BrowserSettingsRepository,
    CardBurialRepository,
    CardDefinitionRepository,
    CardFlagRepository,
    CardSkipRepository,
    CardSuspensionRepository,
    DeckRepository,
    GroupRepository,
    ImportanceRepository,
    NoteOptionRepository,
    NoteRepository,
    NoteTypeRepository,
    PresetOptimizationRepository,
    PresetOptionsRepository,
    RetentionOptionRepository,
    ReviewRatingKeyRepository,
    ScheduleChangeRepository,
    SuggestionSettingsRepository,
    TagRepository,
    WeightProfileRepository,
)

from .browser_index import discard_browser_index_changes, flush_browser_index
from .repositories import (
    SqlBrowserRepository,
    SqlBrowserSettingsRepository,
    SqlCardBurialRepository,
    SqlCardDefinitionRepository,
    SqlCardFlagRepository,
    SqlCardSkipRepository,
    SqlCardSuspensionRepository,
    SqlDeckRepository,
    SqlGroupRepository,
    SqlImportanceRepository,
    SqlNoteOptionRepository,
    SqlNoteRepository,
    SqlNoteTypeRepository,
    SqlPresetOptimizationRepository,
    SqlPresetOptionsRepository,
    SqlRetentionOptionRepository,
    SqlReviewRatingKeyRepository,
    SqlScheduleChangeRepository,
    SqlSuggestionSettingsRepository,
    SqlTagRepository,
    SqlWeightProfileRepository,
)


class SqlContentUnitOfWork:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session = session_factory()
        self._finished = False

        self.note_types: NoteTypeRepository = SqlNoteTypeRepository(self._session)
        self.decks: DeckRepository = SqlDeckRepository(self._session)
        self.notes: NoteRepository = SqlNoteRepository(self._session)
        self.options: NoteOptionRepository = SqlNoteOptionRepository(self._session)
        self.tags: TagRepository = SqlTagRepository(self._session)
        self.card_definitions: CardDefinitionRepository = SqlCardDefinitionRepository(
            self._session
        )
        self.importances: ImportanceRepository = SqlImportanceRepository(
            self._session
        )
        self.groups: GroupRepository = SqlGroupRepository(self._session)
        self.weight_profiles: WeightProfileRepository = SqlWeightProfileRepository(
            self._session
        )
        self.optimizations: PresetOptimizationRepository = (
            SqlPresetOptimizationRepository(self._session)
        )
        self.preset_options: PresetOptionsRepository = SqlPresetOptionsRepository(
            self._session
        )
        self.suspensions: CardSuspensionRepository = SqlCardSuspensionRepository(
            self._session
        )
        self.flags: CardFlagRepository = SqlCardFlagRepository(self._session)
        self.burials: CardBurialRepository = SqlCardBurialRepository(self._session)
        self.skips: CardSkipRepository = SqlCardSkipRepository(self._session)
        self.browser: BrowserRepository = SqlBrowserRepository(self._session)
        self.schedule_changes: ScheduleChangeRepository = (
            SqlScheduleChangeRepository(self._session)
        )
        self.retention_options: RetentionOptionRepository = (
            SqlRetentionOptionRepository(self._session)
        )
        self.rating_keys: ReviewRatingKeyRepository = SqlReviewRatingKeyRepository(
            self._session
        )
        self.suggestion_settings: SuggestionSettingsRepository = (
            SqlSuggestionSettingsRepository(self._session)
        )
        self.browser_settings: BrowserSettingsRepository = (
            SqlBrowserSettingsRepository(self._session)
        )

        self.cards: CardRepository = SqlCardRepository(self._session)
        self.presets: PresetRepository = SqlPresetRepository(self._session)
        self.settings: UserSettingsRepository = SqlUserSettingsRepository(self._session)
        self.review_logs: ReviewLogRepository = SqlReviewLogRepository(self._session)
        self.recycle_bin = SqlRecycleBinRepository(self._session)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        try:
            if not self._finished:
                self._session.rollback()
        finally:
            self._session.close()
            self._finished = True

    def savepoint(self) -> AbstractContextManager[object]:
        """Nest a savepoint so a failed row rolls back without aborting the unit."""
        return self._session.begin_nested()

    def commit(self) -> None:
        flush_browser_index(self._session)
        self._session.commit()
        self._finished = True

    def rollback(self) -> None:
        discard_browser_index_changes(self._session)
        self._session.rollback()
        self._finished = False


class SqlContentUnitOfWorkFactory:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __call__(self) -> SqlContentUnitOfWork:
        return SqlContentUnitOfWork(self._session_factory)
