"""Ports for session persistence and composition."""

from __future__ import annotations

from collections.abc import Callable, Collection, Mapping, Sequence
from datetime import datetime
from typing import Any, Protocol, Self
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory

from fsrs_cards_api.modules.content.daily_limits import DailyLimitClaim
from fsrs_cards_api.modules.content.ports import (
    CardDefinitionRepository,
    DeckRepository,
    ImportanceRepository,
    NoteRepository,
    PresetOptionsRepository,
)
from fsrs_cards_api.modules.reviews.ports import ReviewUndoRepository

from .models import ReviewSession, SessionCounts, SessionItem


class SessionRepository(Protocol):
    def get(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        include_deleted: bool = False,
        for_update: bool = False,
    ) -> ReviewSession | None: ...

    def get_active(self, user_id: UserId) -> ReviewSession | None: ...

    def exists_after(
        self,
        user_id: UserId,
        *,
        created_at: datetime,
        exclude_session_id: UUID,
    ) -> bool: ...

    def list_for_user(
        self,
        user_id: UserId,
        *,
        limit: int,
        deleted: bool = False,
    ) -> Sequence[ReviewSession]: ...

    def add(self, user_id: UserId, session: ReviewSession) -> None: ...

    def save(self, user_id: UserId, session: ReviewSession) -> None: ...

    def purge(self, user_id: UserId, session_id: UUID) -> None: ...


class SessionItemRepository(Protocol):
    def list_for_session(
        self,
        user_id: UserId,
        session_id: UUID,
    ) -> Sequence[SessionItem]: ...

    def get(self, user_id: UserId, item_id: UUID) -> SessionItem | None: ...

    def find_for_card(
        self,
        user_id: UserId,
        session_id: UUID,
        card_id: CardId,
    ) -> SessionItem | None: ...

    def find_by_log(
        self,
        user_id: UserId,
        log_id: ReviewLogId,
    ) -> SessionItem | None: ...

    def add_many(self, user_id: UserId, items: Sequence[SessionItem]) -> None: ...

    def set_ordinals(
        self,
        user_id: UserId,
        session_id: UUID,
        assignments: Sequence[tuple[UUID, int]],
    ) -> None: ...

    def delete_planned(
        self,
        user_id: UserId,
        session_id: UUID,
        item_ids: Sequence[UUID],
    ) -> int: ...

    def mark_reviewed(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        log_id: ReviewLogId,
        reviewed_at: datetime,
    ) -> bool: ...

    def mark_skipped(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        updated_at: datetime,
    ) -> bool: ...

    def revert_review(
        self,
        user_id: UserId,
        item_id: UUID,
        *,
        updated_at: datetime,
    ) -> bool: ...

    def counts(self, user_id: UserId, session_id: UUID) -> SessionCounts: ...

    def breakdown(
        self,
        user_id: UserId,
        *,
        from_day: StudyDay,
        to_day: StudyDay,
        source_kinds: Collection[str] | None = None,
    ) -> Mapping[str, int]: ...


class SessionCardRepository(CardRepository, Protocol):
    """The fsrs card port plus a bulk read used by filtered/ahead planning."""

    def get_many(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[Card]: ...


class PresentationLinkRepository(Protocol):
    def link_review_log(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        log_id: UUID,
        linked_at: datetime,
    ) -> bool: ...

    def reset_for_log(
        self,
        user_id: UserId,
        log_id: UUID,
    ) -> tuple[UUID, ...]: ...


class SessionReviewLogRepository(ReviewLogRepository, Protocol):
    """The fsrs review-log port plus the undo and sequence helpers."""

    def latest_sequence(self, user_id: UserId, card_id: CardId) -> int | None: ...

    def has_log_for_card_on_day(
        self,
        user_id: UserId,
        card_id: CardId,
        study_day: StudyDay,
        *,
        exclude_log_id: ReviewLogId | None = None,
    ) -> bool: ...

    def count_daily_slots_by_deck(
        self,
        user_id: UserId,
        *,
        study_day: StudyDay,
        deck_ids: Collection[UUID],
    ) -> Mapping[UUID, tuple[int, int]]: ...


class SessionUnitOfWork(Protocol):
    sessions: SessionRepository
    session_items: SessionItemRepository
    presentation_links: PresentationLinkRepository
    cards: CardRepository
    session_cards: SessionCardRepository
    presets: PresetRepository
    preset_options: PresetOptionsRepository
    settings: UserSettingsRepository
    review_logs: ReviewLogRepository
    importances: ImportanceRepository
    notes: NoteRepository
    undo: ReviewUndoRepository
    decks: DeckRepository
    card_definitions: CardDefinitionRepository
    card_suspensions: Any
    skips: Any

    def __enter__(self) -> Self: ...

    def __exit__(self, *exc: object) -> None: ...

    def commit(self) -> None: ...

    def rollback(self) -> None: ...


class SessionUnitOfWorkFactory(Protocol):
    def __call__(self) -> SessionUnitOfWork: ...


SessionCommitHook = Callable[[SessionUnitOfWork], None]


class SessionReviewFactory(Protocol):
    """Build a one-shot fsrs UnitOfWorkFactory whose commit hook tags an item."""

    def with_hook(
        self,
        hook: SessionCommitHook,
        *,
        bypass_claims: bool = False,
        daily_claim: DailyLimitClaim | None = None,
    ) -> UnitOfWorkFactory: ...
