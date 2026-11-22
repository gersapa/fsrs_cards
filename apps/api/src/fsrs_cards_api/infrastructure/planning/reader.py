"""PlanningReader over SQLite and the content scope."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import datetime

from exam_revision.domain.errors import InvalidPlanRequest
from exam_revision.domain.models import RevisionScope
from fsrs_core.domain.card import Card
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.fsrs_adapter.repositories import SqlCardRepository
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import review_log_sort_key
from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.service import ContentService


class SqlPlanningReader:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        unit_of_work: UnitOfWorkFactory,
        content: ContentService,
    ) -> None:
        self._session_factory = session_factory
        self._uow = unit_of_work
        self._content = content

    def _scope_card_ids(
        self,
        user_id: UserId,
        scope: RevisionScope,
    ) -> set[CardId]:
        if scope.tags:
            ids: set[CardId] = set()
            for tag in scope.tags:
                ids |= set(
                    self._content.scope_card_ids(
                        user_id,
                        CardFilter(tag=tag),
                    )
                )
            if scope.card_ids:
                allowed = set(
                    self._content.scope_card_ids(
                        user_id,
                        CardFilter(card_ids=scope.card_ids),
                    )
                )
                ids &= allowed
        elif scope.card_ids:
            ids = set(
                self._content.scope_card_ids(
                    user_id,
                    CardFilter(card_ids=scope.card_ids),
                )
            )
        else:
            ids = set(
                self._content.scope_card_ids(
                    user_id,
                    CardFilter(),
                )
            )
        excluded = set(scope.exclude_card_ids)
        return ids - excluded

    def get_cards(self, user_id: UserId, scope: RevisionScope) -> Sequence[Card]:
        ids = self._scope_card_ids(user_id, scope)
        if not ids:
            return ()
        with self._session_factory() as session:
            cards = SqlCardRepository(session).get_many(user_id, tuple(ids))
        presets = set(scope.preset_ids)
        selected = [
            card
            for card in cards
            if card.user_id == user_id
            and (not presets or card.preset_id in presets)
        ]
        selected.sort(key=lambda card: (card.created_at, str(card.id)))
        return tuple(selected)

    def get_settings(self, user_id: UserId) -> UserSettings:
        with self._uow() as uow:
            settings = uow.settings.get(user_id)
        if settings is None:
            raise InvalidPlanRequest(f"no settings for user {user_id}")
        return settings

    def get_presets(
        self,
        user_id: UserId,
        preset_ids: Collection[PresetId],
    ) -> Sequence[SchedulingPreset]:
        with self._uow() as uow:
            presets = list(uow.presets.list_for_user(user_id))
        wanted = set(preset_ids)
        if wanted:
            presets = [preset for preset in presets if preset.id in wanted]
        presets.sort(key=lambda preset: str(preset.id))
        return tuple(presets)

    def list_reviews(
        self,
        user_id: UserId,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReviewLog]:
        with self._uow() as uow:
            logs = uow.review_logs.list_for_user(
                user_id,
                start_utc=start_utc,
                end_utc=end_utc,
            )
        return tuple(
            sorted(
                logs,
                key=lambda log: review_log_sort_key(
                    log.review_time,
                    log.sequence,
                    log.id,
                ),
            )
        )
