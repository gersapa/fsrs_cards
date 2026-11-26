"""Read-only, scope-aware unit of work for workload simulation.

``ForecastService`` only reads settings, presets, and the paginated card lists.
This wrapper keeps the forecast on the app's active-card scope, excludes
suspended and actively buried cards, and projects the nearest deck retention
override onto cards that do not carry their own. It never writes.
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import replace
from datetime import datetime
from typing import Any, Self, cast

from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.ports.repositories import (
    CardRepository,
    PresetRepository,
    ReviewLogRepository,
    UserSettingsRepository,
)

from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.ports import (
    ContentUnitOfWork,
    ContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.service import ContentService

from .errors import SimulationRequestTooLarge

MAX_FORECAST_CARD_DAYS = 20_000_000
"""Upper bound on cards × days × replicates × retention points per request."""


class ScopedSimulationCardRepository:
    """A read-only card repository filtered to the simulation scope.

    The base repository applies ``limit`` before returning a page. Filtering a
    single page in place would make a short page look like exhaustion to
    ``ForecastService``, so this wrapper drains base pages until it has
    ``limit`` allowed cards or the base query is genuinely exhausted.
    """

    def __init__(
        self,
        inner: CardRepository,
        allowed: set[CardId],
        content_service: ContentService,
        uow: ContentUnitOfWork,
        user_id: UserId,
    ) -> None:
        self._inner = inner
        self._allowed = allowed
        self._content_service = content_service
        self._uow = uow
        self._user_id = user_id

    def _with_deck_retention(self, cards: Sequence[Card]) -> list[Card]:
        if not cards:
            return []
        contexts = self._content_service.card_contexts_in(
            self._uow,
            self._user_id,
            [card.id for card in cards],
        )
        projected: list[Card] = []
        for card in cards:
            override = card.retention_override
            if override is None:
                context = contexts.get(card.id)
                if context is not None:
                    override = context.deck_retention_override
            projected.append(
                card
                if override == card.retention_override
                else replace(card, retention_override=override)
            )
        return projected

    def get(self, user_id: UserId, card_id: CardId) -> Card | None:
        if card_id not in self._allowed:
            return None
        card = self._inner.get(user_id, card_id)
        if card is None:
            return None
        return self._with_deck_retention([card])[0]

    def add(self, user_id: UserId, card: Card) -> None:
        raise RuntimeError("simulation is read-only")

    def save(
        self,
        user_id: UserId,
        card: Card,
        *,
        expected_version: int,
    ) -> Card:
        raise RuntimeError("simulation is read-only")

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
        collected: list[Card] = []
        cursor = after
        while len(collected) < limit:
            remaining = limit - len(collected)
            page_limit = max(remaining, 500)
            page = self._inner.list_due_cards(
                user_id,
                now_utc=now_utc,
                states=states,
                preset_id=preset_id,
                limit=page_limit,
                after=cursor,
            )
            if not page:
                break
            cursor = (page[-1].due, page[-1].id)
            collected.extend(
                card for card in page if card.id in self._allowed
            )
            if len(page) < page_limit:
                break
        return tuple(self._with_deck_retention(collected[:limit]))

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
        collected: list[Card] = []
        cursor = after
        while len(collected) < limit:
            remaining = limit - len(collected)
            page_limit = max(remaining, 500)
            page = self._inner.list_new_cards(
                user_id,
                preset_id=preset_id,
                limit=page_limit,
                after=cursor,
            )
            if not page:
                break
            cursor = (page[-1].created_at, page[-1].id)
            collected.extend(
                card for card in page if card.id in self._allowed
            )
            if len(page) < page_limit:
                break
        return tuple(self._with_deck_retention(collected[:limit]))

    def _scoped_cards(self, user_id: UserId) -> Sequence[Card]:
        cards = cast(Any, self._uow.cards).get_many(
            user_id, tuple(self._allowed)
        )
        return cast(Sequence[Card], cards)

    def count_due_cards(
        self,
        user_id: UserId,
        *,
        now_utc: datetime,
        states: Collection[State],
        preset_id: PresetId | None = None,
    ) -> int:
        return sum(
            1
            for card in self._scoped_cards(user_id)
            if card.state in states
            and card.due <= now_utc
            and (preset_id is None or card.preset_id == preset_id)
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
        return sum(
            1
            for card in self._scoped_cards(user_id)
            if card.state in states
            and start_utc <= card.due <= end_utc
            and (preset_id is None or card.preset_id == preset_id)
        )

    def count_new_cards(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId | None = None,
    ) -> int:
        return sum(
            1
            for card in self._scoped_cards(user_id)
            if card.state is State.NEW
            and (preset_id is None or card.preset_id == preset_id)
        )

    def delete(
        self,
        user_id: UserId,
        card_id: CardId,
        *,
        expected_version: int,
    ) -> None:
        raise RuntimeError("simulation is read-only")


class SimulationUnitOfWorkFactory:
    """Per-request factory implementing the fsrs ``UnitOfWorkFactory``."""

    def __init__(
        self,
        content_uow_factory: ContentUnitOfWorkFactory,
        content_service: ContentService,
        user_id: UserId,
        card_filter: CardFilter,
        *,
        horizon_days: int,
        method: str,
        ratings: str,
        replicates: int,
        multiplier: int = 1,
        max_card_days: int = MAX_FORECAST_CARD_DAYS,
    ) -> None:
        self._content_uow_factory = content_uow_factory
        self._content_service = content_service
        self._user_id = user_id
        self._card_filter = card_filter
        self._horizon_days = horizon_days
        self._method = method
        self._ratings = ratings
        self._replicates = replicates
        self._multiplier = max(1, multiplier)
        self._max_card_days = max_card_days
        self.card_count = 0

    def __call__(self) -> ScopedSimulationUnitOfWork:
        return ScopedSimulationUnitOfWork(self)

    def _resolve(self, inner: ContentUnitOfWork) -> set[CardId]:
        ids = self._content_service.scope_card_ids_in(
            inner, self._user_id, self._card_filter
        )
        allowed = {CardId(card_id) for card_id in ids}
        suspended = self._content_service.suspended_card_ids_in(
            inner, self._user_id, ids
        )
        buried = self._content_service.buried_card_ids_in(
            inner, self._user_id, ids
        )
        allowed -= {CardId(card_id) for card_id in suspended}
        allowed -= {CardId(card_id) for card_id in buried}
        self.card_count = len(allowed)
        self._check_bound()
        return allowed

    def _check_bound(self) -> None:
        if self.card_count == 0:
            return
        replicates = (
            self._replicates
            if self._method != "upstream" and self._ratings == "profile"
            else 1
        )
        card_days = (
            self.card_count
            * self._horizon_days
            * replicates
            * self._multiplier
        )
        if card_days > self._max_card_days:
            raise SimulationRequestTooLarge(
                "Forecast is too large: "
                f"{self.card_count:,} active cards × {self._horizon_days} days"
                f" × {replicates} replicate(s) × {self._multiplier} point(s)"
                f" exceeds the {self._max_card_days:,} card-day limit. "
                "Narrow the scope or horizon."
            )


class ScopedSimulationUnitOfWork:
    """A read-only content UoW exposing the fsrs simulation ports."""

    cards: CardRepository
    presets: PresetRepository
    settings: UserSettingsRepository
    review_logs: ReviewLogRepository

    def __init__(self, factory: SimulationUnitOfWorkFactory) -> None:
        self._factory = factory
        self._inner: ContentUnitOfWork | None = None

    def __enter__(self) -> Self:
        inner = self._factory._content_uow_factory()
        inner.__enter__()
        try:
            allowed = self._factory._resolve(inner)
        except BaseException:
            inner.__exit__(None, None, None)
            raise
        self._inner = inner
        self.cards = ScopedSimulationCardRepository(
            inner.cards,
            allowed,
            self._factory._content_service,
            inner,
            self._factory._user_id,
        )
        self.presets = inner.presets
        self.settings = inner.settings
        self.review_logs = inner.review_logs
        return self

    def __exit__(self, *exc: object) -> None:
        inner = self._inner
        self._inner = None
        if inner is not None:
            inner.__exit__(*exc)

    def commit(self) -> None:
        # ForecastService never commits; keep the read-only contract explicit.
        return None

    def rollback(self) -> None:
        if self._inner is not None:
            self._inner.rollback()


__all__ = [
    "MAX_FORECAST_CARD_DAYS",
    "ScopedSimulationCardRepository",
    "ScopedSimulationUnitOfWork",
    "SimulationUnitOfWorkFactory",
]
