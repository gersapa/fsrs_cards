"""Session composition, persistence, and queue state."""

from __future__ import annotations

import hashlib
import random
import secrets
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from fsrs_core.application.effective_config import EffectiveConfigResolver
from fsrs_core.domain.card import Card
from fsrs_core.domain.config import SchedulerConfig
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.errors import (
    InvalidRetention,
)
from fsrs_core.kernel.errors import ValidationError as FsrsValidationError
from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_calendar import StudyCalendar
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.scheduler_engine import SchedulerEngine

from fsrs_cards_api.modules.content.daily_limits import (
    LimitPoolPolicy,
    apply_new_review_clamp,
    resolve_deck_limits,
    resolve_limit_pools,
)
from fsrs_cards_api.modules.content.errors import DeckNotFound
from fsrs_cards_api.modules.content.importance import (
    DEFAULT_IMPORTANCE_LABELS,
    ImportanceResolution,
    resolve_importance,
)
from fsrs_cards_api.modules.content.models import CardFilter, Deck
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.shared.generation import library_generation

from .errors import (
    EmptyAheadHorizon,
    EmptySessionScope,
    InvalidScope,
    ScheduledAheadNotAllowed,
    SessionItemNotFound,
    SessionItemNotPlanned,
    SessionNotActive,
    SessionNotDeleted,
    SessionNotFound,
)
from .horizon import ahead_eligible, local_day_end, order_ahead
from .models import (
    SCOPE_SCHEMA_VERSION,
    SETTINGS_SCHEMA_VERSION,
    DisplayOrder,
    QueueCandidate,
    QueueMeta,
    ReviewSession,
    ReviewStream,
    ReviewStreamCounts,
    ReviewStreamItem,
    SessionItem,
    SessionQueueItem,
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from .ports import (
    SessionReviewLogRepository,
    SessionUnitOfWork,
    SessionUnitOfWorkFactory,
)
from .queue import order_candidates, stream_seed
from .reconcile import resolve_pending_items
from .weighted import (
    DeckInfo,
    WeightedBucket,
    allocate_weighted,
    resolve_deck_weights,
)

_QUEUE_FETCH_LIMIT = 10_000

ReviewStreamMode = Literal["standard", "forced", "cram"]


@dataclass(frozen=True, slots=True)
class _PlanInputs:
    card_ids: frozenset[CardId]
    excluded_ids: frozenset[UUID]
    branch_importance: Mapping[UUID, int]


@dataclass(slots=True)
class _DeckBudget:
    new_remaining: int
    review_remaining: int


@dataclass(slots=True)
class _PoolBudget:
    deck_id: UUID
    deck_ids: tuple[UUID, ...]
    new_remaining: int
    review_remaining: int


@dataclass(slots=True)
class _LimitBudgets:
    by_deck: dict[UUID, _DeckBudget]
    pools: tuple[_PoolBudget, ...]


_TIER_DEFAULT_VALUES: dict[int, float] = {
    label.tier: float(label.value_tenths) for label in DEFAULT_IMPORTANCE_LABELS
}


def _with_importance_values(
    candidates: Sequence[QueueCandidate],
    branch_importance: Mapping[UUID, int],
) -> list[QueueCandidate]:
    """Set each candidate's ordering weight from its resolved value.

    A single-deck scope composes the card value with the first-level branch
    importance (``value × branch / 50``); every other scope uses the card value
    alone. The root deck's own branch importance is never used: cards directly
    in it resolve to the neutral 50 in ``card_branch_importance``.
    """
    weighted: list[QueueCandidate] = []
    for candidate in candidates:
        value = candidate.importance_value
        base = (
            float(value)
            if value is not None
            else _TIER_DEFAULT_VALUES.get(candidate.importance_tier, 20.0)
        )
        branch = branch_importance.get(candidate.card.id)
        weight = base if branch is None else base * branch / 50.0
        weighted.append(replace(candidate, weight=weight))
    return weighted


def _review_due_before(calendar: StudyCalendar, day: StudyDay) -> datetime:
    """The last instant of ``day``, the availability bound for REVIEW cards.

    ``list_due_cards`` is inclusive, so subtract a microsecond from the next
    study day's start rather than admitting a card due at tomorrow's midnight.
    """
    return calendar.day_start(day.add_days(1)) - timedelta(microseconds=1)


@dataclass(frozen=True, slots=True)
class _SetComposition:
    """The resolved axes of a composed set, stored with the session."""

    filtered: bool
    weighted: bool
    target_count: int | None
    weights: Mapping[UUID, int]
    weight_profile_id: UUID | None
    allow_ahead: bool
    ahead_horizon_days: int
    ahead_target_count: int | None

    @property
    def mode(self) -> str:
        if self.filtered:
            return "filtered"
        if self.weighted:
            return "weighted"
        return "normal"

    def to_json(self) -> dict[str, object]:
        return {
            "mode": self.mode,
            "filtered": self.filtered,
            "weighted": self.weighted,
            "target_count": self.target_count,
            "weights": {
                str(deck_id): weight for deck_id, weight in self.weights.items()
            },
            "weight_profile_id": (
                str(self.weight_profile_id)
                if self.weight_profile_id is not None
                else None
            ),
            "allow_ahead": self.allow_ahead,
            "ahead_horizon_days": self.ahead_horizon_days,
            "ahead_target_count": self.ahead_target_count,
        }


def _settings_json(
    settings: SessionSettings,
    seed: int,
    composition: _SetComposition,
    *,
    limit_pool_policy: LimitPoolPolicy | None = None,
) -> dict[str, object]:
    data: dict[str, object] = dict(settings.to_json(seed))
    data["schema_version"] = SETTINGS_SCHEMA_VERSION
    data.update(composition.to_json())
    if limit_pool_policy is not None:
        data["limit_pool_policy"] = limit_pool_policy.to_json()
    return data


def _iso_utc(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat()


class SessionService:
    def __init__(
        self,
        unit_of_work: SessionUnitOfWorkFactory,
        content: ContentService,
        clock: Clock,
        engine: SchedulerEngine | None = None,
    ) -> None:
        self._uow = unit_of_work
        self._content = content
        self._clock = clock
        self._engine = engine
        # Last built state per (user, session, include_deleted). Any committed
        # write bumps the library generation and invalidates it; a study-day
        # rollover also invalidates it because skipped_card_ids is day-scoped.
        self._state_cache: dict[
            tuple[UserId, UUID, bool],
            tuple[int, StudyCalendar | None, date | None, SessionState],
        ] = {}

    # -- planning ----------------------------------------------------------

    def _plan_inputs(self, user_id: UserId, scope: SessionScope) -> _PlanInputs:
        scope_ids = set(
            self._content.scope_card_ids(user_id, scope.to_card_filter())
        )
        suspended_ids = self._content.suspended_card_ids(user_id, tuple(scope_ids))
        excluded_ids = suspended_ids | self._content.buried_card_ids(
            user_id, tuple(scope_ids)
        )
        branch_importance: dict[UUID, int] = {}
        if (
            len(scope.deck_ids) == 1
            and scope.tag is None
            and scope.group_id is None
            and scope.rsd is None
            and not scope.card_ids
            and not scope.query
        ):
            branch_importance = self._content.card_branch_importance(
                user_id,
                scope.deck_ids[0],
                tuple(scope_ids),
            )
        return _PlanInputs(
            card_ids=frozenset(scope_ids),
            excluded_ids=frozenset(excluded_ids),
            branch_importance=branch_importance,
        )

    @staticmethod
    def _resolve_importances(
        uow: SessionUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> dict[UUID, ImportanceResolution]:
        """Resolve each card's tier and ordering value in one open unit of work.

        The three label values are loaded once; resolution then follows the
        content precedence: explicit card tier > note tier > c.
        """
        wanted = tuple(dict.fromkeys(CardId(card_id) for card_id in card_ids))
        if not wanted:
            return {}
        labels = {label.tier: label for label in uow.importances.labels(user_id)}
        for default in DEFAULT_IMPORTANCE_LABELS:
            labels.setdefault(default.tier, default)
        definitions = uow.card_definitions.list_active_for_card_ids(
            user_id,
            wanted,
        )
        notes = {
            note.id: note
            for note in uow.notes.get_many(
                user_id,
                tuple({definition.note_id for definition in definitions}),
            )
        }
        card_tiers = uow.importances.get_many(user_id, wanted)

        resolutions: dict[UUID, ImportanceResolution] = {}
        for definition in definitions:
            note = notes.get(definition.note_id)
            resolutions[definition.fsrs_card_id] = resolve_importance(
                card_tiers.get(definition.fsrs_card_id),
                None if note is None else note.importance,
                labels=labels,
            )
        fallback = resolve_importance(None, None, labels=labels)
        for card_id in wanted:
            resolutions.setdefault(card_id, fallback)
        return resolutions

    def _deck_budgets(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        day: StudyDay,
        scope: SessionScope | None = None,
    ) -> _LimitBudgets:
        """Remaining new/review slots per deck and per subtree pool."""
        decks = list(uow.decks.list_for_user(user_id))
        presets = {
            UUID(str(preset.id)): preset
            for preset in uow.presets.list_for_user(user_id)
        }
        today = uow.decks.today_limits(
            user_id,
            tuple(deck.id for deck in decks),
            day,
        )
        limits = resolve_deck_limits(decks, presets, today, day)
        used = cast(
            SessionReviewLogRepository,
            uow.review_logs,
        ).count_daily_slots_by_deck(
            user_id,
            study_day=day,
            deck_ids=tuple(limits),
        )
        budget_by_deck: dict[UUID, _DeckBudget] = {}
        preset_options = {
            preset_id: uow.preset_options.get(user_id, preset_id)
            for preset_id in presets
        }
        for deck in decks:
            limit = limits.get(deck.id)
            if limit is None:
                continue
            new_used, review_used = used.get(deck.id, (0, 0))
            new_remaining = max(0, limit.new_per_day - new_used)
            review_remaining = max(0, limit.reviews_per_day - review_used)
            options = preset_options.get(deck.preset_id)
            new_remaining = apply_new_review_clamp(
                new_remaining,
                review_remaining,
                new_cards_ignore_review_limit=(
                    options.new_cards_ignore_review_limit
                    if options is not None
                    else True
                ),
            )
            budget_by_deck[deck.id] = _DeckBudget(
                new_remaining=new_remaining,
                review_remaining=review_remaining,
            )

        pools: tuple[_PoolBudget, ...] = ()
        if scope is not None and scope.is_single_deck:
            deck_by_id = {deck.id: deck for deck in decks}
            selected = deck_by_id.get(scope.deck_ids[0])
            if selected is not None:
                selected_options = preset_options.get(selected.preset_id)
                policy = LimitPoolPolicy(
                    selected_deck_id=selected.id,
                    include_subdecks=scope.include_subdecks,
                    from_top=bool(
                        selected_options is not None
                        and selected_options.limits_start_from_top
                    ),
                )
                built: list[_PoolBudget] = []
                for pool in resolve_limit_pools(decks, limits, policy):
                    new_used = sum(
                        used.get(deck_id, (0, 0))[0]
                        for deck_id in pool.deck_ids
                    )
                    review_used = sum(
                        used.get(deck_id, (0, 0))[1]
                        for deck_id in pool.deck_ids
                    )
                    new_remaining = max(0, pool.new_per_day - new_used)
                    review_remaining = max(
                        0,
                        pool.reviews_per_day - review_used,
                    )
                    owner = deck_by_id.get(pool.deck_id)
                    owner_options = (
                        preset_options.get(owner.preset_id)
                        if owner is not None
                        else None
                    )
                    built.append(
                        _PoolBudget(
                            deck_id=pool.deck_id,
                            deck_ids=pool.deck_ids,
                            new_remaining=apply_new_review_clamp(
                                new_remaining,
                                review_remaining,
                                new_cards_ignore_review_limit=(
                                    owner_options.new_cards_ignore_review_limit
                                    if owner_options is not None
                                    else True
                                ),
                            ),
                            review_remaining=review_remaining,
                        )
                    )
                pools = tuple(built)
        return _LimitBudgets(by_deck=budget_by_deck, pools=pools)

    def _due_candidates(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        scope: SessionScope,
        settings: SessionSettings,
        *,
        now: datetime,
        day: StudyDay,
        review_due_before: datetime,
        inputs: _PlanInputs,
    ) -> list[QueueCandidate]:
        if not inputs.card_ids:
            return []
        scope_ids = inputs.card_ids
        excluded_ids = inputs.excluded_ids
        fetched: list[
            tuple[Card, Literal["learning", "review", "new"]]
        ] = []
        for preset in uow.presets.list_for_user(user_id):
            learning = uow.cards.list_due_cards(
                user_id,
                now_utc=now,
                states=(State.LEARNING, State.RELEARNING),
                preset_id=preset.id,
                limit=_QUEUE_FETCH_LIMIT,
            )
            fetched.extend(
                (card, "learning")
                for card in learning
                if card.id in scope_ids and card.id not in excluded_ids
            )

            # REVIEW cards are due for their whole study day: fsrs_core keeps
            # the review's original time of day, but the scheduler's unit is
            # the study day (apply_due_policy clamps to it) and a same-day
            # review uses the same elapsed study days. LEARNING and RELEARNING
            # steps stay minute-level and use ``now``.
            reviews = uow.cards.list_due_cards(
                user_id,
                now_utc=review_due_before,
                states=(State.REVIEW,),
                preset_id=preset.id,
                limit=_QUEUE_FETCH_LIMIT,
            )
            fetched.extend(
                (card, "review")
                for card in reviews
                if card.id in scope_ids and card.id not in excluded_ids
            )

            if scope.include_new:
                new_cards = uow.cards.list_new_cards(
                    user_id,
                    preset_id=preset.id,
                    limit=_QUEUE_FETCH_LIMIT,
                )
                fetched.extend(
                    (card, "new")
                    for card in new_cards
                    if card.id in scope_ids and card.id not in excluded_ids
                )

        display_order = settings.display_order
        if display_order is not None and fetched:
            fetched = self._gather_new_cards(
                uow,
                user_id,
                fetched,
                display_order,
                day,
            )
        limit_budgets = self._deck_budgets(uow, user_id, day, scope)
        budgets = limit_budgets.by_deck
        pools = limit_budgets.pools
        deck_map = (
            uow.card_definitions.card_deck_map(
                user_id,
                tuple(card.id for card, _category in fetched),
            )
            if fetched
            else {}
        )
        review_left = settings.review_limit
        new_left = settings.new_limit
        picked: list[
            tuple[Card, Literal["learning", "review", "new"]]
        ] = []
        for card, category in fetched:
            if category == "learning":
                # Learning and relearning reviews bypass daily limits.
                picked.append((card, category))
                continue
            deck_id = deck_map.get(card.id)
            budget = budgets.get(deck_id) if deck_id is not None else None
            if category == "review":
                if review_left is not None and review_left <= 0:
                    continue
                if budget is not None and budget.review_remaining <= 0:
                    continue
                if any(pool.review_remaining <= 0 for pool in pools):
                    continue
                if budget is not None:
                    budget.review_remaining -= 1
                for pool in pools:
                    pool.review_remaining -= 1
                picked.append((card, category))
                if review_left is not None:
                    review_left -= 1
            else:
                if new_left is not None and new_left <= 0:
                    continue
                if budget is not None and budget.new_remaining <= 0:
                    continue
                if any(pool.new_remaining <= 0 for pool in pools):
                    continue
                if budget is not None:
                    budget.new_remaining -= 1
                for pool in pools:
                    pool.new_remaining -= 1
                picked.append((card, category))
                if new_left is not None:
                    new_left -= 1
        importances = self._resolve_importances(
            uow,
            user_id,
            [card.id for card, _category in picked],
        )
        meta = (
            self._queue_meta(uow, user_id, [card for card, _category in picked])
            if display_order is not None
            else {}
        )
        return _with_importance_values(
            [
                QueueCandidate(
                    card=card,
                    category=category,
                    importance_tier=importances[card.id].tier,
                    importance_value=importances[card.id].value_tenths,
                    meta=meta.get(card.id),
                )
                for card, category in picked
            ],
            inputs.branch_importance,
        )

    # -- display order (ADR 0026) -----------------------------------------

    @staticmethod
    def _is_single_deck_scope(scope: SessionScope) -> bool:
        return scope.is_single_deck

    def _resolve_display_order(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        scope: SessionScope,
    ) -> DisplayOrder | None:
        """The deck preset's display order for a single-deck scope."""
        if not self._is_single_deck_scope(scope):
            return None
        deck = uow.decks.get(user_id, scope.deck_ids[0])
        if deck is None:
            return None
        options = uow.preset_options.get(user_id, deck.preset_id)
        if options is None:
            return None
        return DisplayOrder.from_preset_options(options)

    @staticmethod
    def _display_seed(user_id: UserId, day: StudyDay) -> int:
        payload = f"display-order-v1:{user_id}:{day.value}".encode()
        digest = hashlib.blake2b(payload, digest_size=8).digest()
        return int.from_bytes(digest, "big")

    @staticmethod
    def _deck_paths(decks: Sequence[Deck]) -> dict[UUID, tuple[tuple[int, str], ...]]:
        by_id = {deck.id: deck for deck in decks}
        cache: dict[UUID, tuple[tuple[int, str], ...]] = {}

        def path(deck_id: UUID) -> tuple[tuple[int, str], ...]:
            if deck_id in cache:
                return cache[deck_id]
            deck = by_id.get(deck_id)
            if deck is None:
                return ()
            parent = path(deck.parent_id) if deck.parent_id is not None else ()
            value = parent + ((deck.position, str(deck.id)),)
            cache[deck_id] = value
            return value

        return {deck_id: path(deck_id) for deck_id in by_id}

    def _queue_meta(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        cards: Sequence[Card],
    ) -> dict[CardId, QueueMeta]:
        if not cards:
            return {}
        definitions = {
            definition.fsrs_card_id: definition
            for definition in uow.card_definitions.list_active_for_card_ids(
                user_id,
                tuple(card.id for card in cards),
            )
        }
        note_ids = tuple(
            dict.fromkeys(
                definition.note_id for definition in definitions.values()
            )
        )
        notes = (
            {note.id: note for note in uow.notes.get_many(user_id, note_ids)}
            if note_ids
            else {}
        )
        paths = self._deck_paths(uow.decks.list_for_user(user_id))
        meta: dict[CardId, QueueMeta] = {}
        for card in cards:
            definition = definitions.get(card.id)
            note = notes.get(definition.note_id) if definition is not None else None
            deck_id = note.deck_id if note is not None else None
            meta[card.id] = QueueMeta(
                deck_id=deck_id,
                deck_path=paths.get(deck_id, ()) if deck_id is not None else (),
                note_id=definition.note_id if definition is not None else None,
                note_created_at=note.created_at if note is not None else None,
                template_key=(
                    definition.template_key if definition is not None else None
                ),
                card_ordinal=definition.ordinal if definition is not None else 0,
            )
        return meta

    def _gather_new_cards(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        fetched: Sequence[tuple[Card, Literal["learning", "review", "new"]]],
        display: DisplayOrder,
        day: StudyDay,
    ) -> list[tuple[Card, Literal["learning", "review", "new"]]]:
        """Order the NEW entries before the allowance picks from them."""
        new_entries = [entry for entry in fetched if entry[1] == "new"]
        if not new_entries:
            return list(fetched)
        meta = self._queue_meta(
            uow,
            user_id,
            [card for card, _category in new_entries],
        )
        rng = random.Random(self._display_seed(user_id, day))
        note_ids = sorted(
            {
                meta[card.id].note_id
                for card, _category in new_entries
                if meta[card.id].note_id is not None
            },
            key=str,
        )
        rng.shuffle(note_ids)
        note_rank = {note_id: index for index, note_id in enumerate(note_ids)}
        card_ids = sorted((card.id for card, _category in new_entries), key=str)
        rng.shuffle(card_ids)
        card_rank = {card_id: index for index, card_id in enumerate(card_ids)}

        def key(
            entry: tuple[Card, Literal["learning", "review", "new"]],
        ) -> tuple[object, ...]:
            card, _category = entry
            item = meta[card.id]
            note_ts = (
                item.note_created_at.timestamp()
                if item.note_created_at is not None
                else 0.0
            )
            note_key = str(item.note_id)
            order = display.new_gather_order
            if order == "random_cards":
                return (card_rank.get(card.id, 0), str(card.id))
            if order == "random_notes":
                return (
                    note_rank.get(item.note_id, 0),
                    item.card_ordinal,
                    str(card.id),
                )
            if order == "ascending_position":
                return (note_ts, note_key, item.card_ordinal, str(card.id))
            if order == "descending_position":
                return (-note_ts, note_key, item.card_ordinal, str(card.id))
            if order == "deck_random_notes":
                return (
                    item.deck_path,
                    note_rank.get(item.note_id, 0),
                    item.card_ordinal,
                    str(card.id),
                )
            return (
                item.deck_path,
                note_ts,
                note_key,
                item.card_ordinal,
                str(card.id),
            )

        ordered_new = sorted(new_entries, key=key)
        others = [entry for entry in fetched if entry[1] != "new"]
        return others + ordered_new

    def _retrievability_for_candidates(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        cards: Sequence[Card],
        calendar: StudyCalendar,
        at: datetime,
    ) -> dict[CardId, float]:
        if self._engine is None or not cards:
            return {}
        presets = {preset.id: preset for preset in uow.presets.list_for_user(user_id)}
        resolver = EffectiveConfigResolver()
        resolved: dict[
            tuple[UUID, float | None], SchedulerConfig | None
        ] = {}
        values: dict[CardId, float] = {}
        for card in cards:
            if (
                card.state is State.NEW
                or card.last_review is None
                or card.stability is None
            ):
                continue
            preset = presets.get(card.preset_id)
            if preset is None:
                continue
            elapsed = calendar.elapsed_study_days(card.last_review, at)
            engine_days = (
                0
                if card.state in (State.LEARNING, State.RELEARNING)
                and at - card.last_review < timedelta(days=1)
                else elapsed
            )
            key = (card.preset_id, card.retention_override)
            if key not in resolved:
                try:
                    resolved[key] = resolver.resolve(preset, card).scheduler
                except (FsrsValidationError, InvalidRetention):
                    resolved[key] = None
            scheduler = resolved[key]
            if scheduler is None:
                continue
            values[card.id] = self._engine.retrievability(
                card,
                at,
                engine_days,
                scheduler,
            )
        return values

    def _apply_display_order(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        candidates: Sequence[QueueCandidate],
        settings: SessionSettings,
        *,
        calendar: StudyCalendar,
        day: StudyDay,
        at: datetime,
    ) -> list[QueueCandidate]:
        display = settings.display_order
        if display is None or not candidates:
            return list(candidates)
        meta = self._queue_meta(
            uow,
            user_id,
            [candidate.card for candidate in candidates],
        )
        values: dict[CardId, float] = {}
        if display.review_sort_order in (
            "ascending_retrievability",
            "descending_retrievability",
        ):
            values = self._retrievability_for_candidates(
                uow,
                user_id,
                [
                    candidate.card
                    for candidate in candidates
                    if candidate.category == "review"
                ],
                calendar,
                at,
            )
        decorated: list[QueueCandidate] = []
        for candidate in candidates:
            interday = (
                candidate.category == "learning"
                and candidate.card.last_review is not None
                and calendar.study_day(candidate.card.last_review) < day
            )
            decorated.append(
                replace(
                    candidate,
                    interday=interday,
                    meta=candidate.meta or meta.get(candidate.card.id),
                    retrievability=values.get(candidate.card.id),
                )
            )
        return decorated

    def _plan(
        self,
        user_id: UserId,
        scope: SessionScope,
        settings: SessionSettings,
        *,
        now: datetime,
        seed: int,
        ahead_horizon_days: int | None = None,
        ahead_target_count: int | None = None,
    ) -> tuple[list[QueueCandidate], list[QueueCandidate], StudyDay]:
        inputs = self._plan_inputs(user_id, scope)
        with self._uow() as uow:
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            calendar = user_settings.calendar
            day = calendar.study_day(now)
            review_due_before = _review_due_before(calendar, day)
            candidates = self._due_candidates(
                uow,
                user_id,
                scope,
                settings,
                now=now,
                day=day,
                review_due_before=review_due_before,
                inputs=inputs,
            )
            candidates = self._apply_display_order(
                uow,
                user_id,
                candidates,
                settings,
                calendar=calendar,
                day=day,
                at=now,
            )
            ahead_candidates: list[QueueCandidate] = []
            if ahead_horizon_days is not None and inputs.card_ids:
                horizon_end = local_day_end(
                    now,
                    ahead_horizon_days,
                    calendar.tz,
                )
                selected_ids = {candidate.card.id for candidate in candidates}
                scope_cards = uow.session_cards.get_many(
                    user_id,
                    tuple(inputs.card_ids),
                )
                eligible = [
                    card
                    for card in scope_cards
                    if card.id not in selected_ids
                    and card.id not in inputs.excluded_ids
                    and ahead_eligible(card, now, horizon_end)
                ]
                importances = self._resolve_importances(
                    uow,
                    user_id,
                    [card.id for card in eligible],
                )
                ahead_candidates = _with_importance_values(
                    [
                        QueueCandidate(
                            card=card,
                            category="review",
                            importance_tier=importances[card.id].tier,
                            importance_value=importances[card.id].value_tenths,
                            source_kind="ahead",
                        )
                        for card in eligible
                    ],
                    inputs.branch_importance,
                )
                ahead_candidates = order_ahead(
                    ahead_candidates,
                    settings,
                    seed,
                    calendar.tz,
                )
                if ahead_target_count is not None:
                    ahead_candidates = ahead_candidates[:ahead_target_count]
            return candidates, ahead_candidates, day

    def stream_candidates(
        self,
        user_id: UserId,
        scope: SessionScope,
        settings: SessionSettings,
        *,
        now: datetime,
        mode: ReviewStreamMode = "standard",
    ) -> tuple[list[QueueCandidate], StudyDay]:
        """Compose the sessionless review stream for one ad-hoc mode."""
        inputs = self._plan_inputs(user_id, scope)
        with self._uow() as uow:
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            calendar = user_settings.calendar
            day = calendar.study_day(now)
            review_due_before = _review_due_before(calendar, day)
            if mode == "forced":
                candidates = self._forced_candidates(
                    uow,
                    user_id,
                    scope,
                    now=now,
                    day=day,
                    review_due_before=review_due_before,
                    inputs=inputs,
                    calendar=calendar,
                )
            elif mode == "cram":
                candidates = self._cram_candidates(
                    uow,
                    user_id,
                    scope,
                    inputs=inputs,
                )
            else:
                candidates = self._due_candidates(
                    uow,
                    user_id,
                    scope,
                    settings,
                    now=now,
                    day=day,
                    review_due_before=review_due_before,
                    inputs=inputs,
                )
            candidates = self._apply_display_order(
                uow,
                user_id,
                candidates,
                settings,
                calendar=calendar,
                day=day,
                at=now,
            )
            skipped = self._skipped_ids_in(
                uow,
                user_id,
                [candidate.card.id for candidate in candidates],
                calendar=calendar,
                now=now,
            )
            if skipped:
                candidates = [
                    candidate
                    for candidate in candidates
                    if candidate.card.id not in skipped
                ]
        return candidates, day

    @staticmethod
    def _skipped_ids_in(
        uow: SessionUnitOfWork,
        user_id: UserId,
        card_ids: Sequence[CardId],
        *,
        calendar: Any,
        now: datetime,
    ) -> set[CardId]:
        """Cards deferred by a same-day skip whose threshold is not reached."""
        if not card_ids:
            return set()
        day = calendar.study_day(now)
        grades_today = uow.skips.grade_count_on_day(user_id, day)
        found = uow.skips.skipped_ids(
            user_id,
            tuple(card_ids),
            on_day=day.value.isoformat(),
            grades_today=grades_today,
        )
        return {CardId(card_id) for card_id in found}

    def _forced_candidates(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        scope: SessionScope,
        *,
        now: datetime,
        day: StudyDay,
        review_due_before: datetime,
        inputs: _PlanInputs,
        calendar: StudyCalendar,
    ) -> list[QueueCandidate]:
        """All due/overdue reviews plus every review not reviewed today (even
        with a future due), all new, and every learning/relearning card not
        reviewed today, with no daily limits."""
        if not inputs.card_ids:
            return []
        picked: list[
            tuple[Card, Literal["learning", "review", "new"]]
        ] = []
        for card in uow.session_cards.get_many(
            user_id,
            tuple(inputs.card_ids),
        ):
            if card.id in inputs.excluded_ids:
                continue
            if card.state in (State.LEARNING, State.RELEARNING):
                if (
                    card.due <= now
                    or card.last_review is None
                    or calendar.study_day(card.last_review) != day
                ):
                    picked.append((card, "learning"))
            elif card.state is State.REVIEW:
                if (
                    card.due <= review_due_before
                    or card.last_review is None
                    or calendar.study_day(card.last_review) != day
                ):
                    picked.append((card, "review"))
            elif card.state is State.NEW and scope.include_new:
                picked.append((card, "new"))
        return self._candidates_from_picked(
            uow,
            user_id,
            picked[:_QUEUE_FETCH_LIMIT],
            inputs,
        )

    def _cram_candidates(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        scope: SessionScope,
        *,
        inputs: _PlanInputs,
    ) -> list[QueueCandidate]:
        """Every active card in scope, regardless of due or reviewed today."""
        if not inputs.card_ids:
            return []
        allowed = {State.LEARNING, State.RELEARNING, State.REVIEW}
        if scope.include_new:
            allowed.add(State.NEW)
        picked: list[
            tuple[Card, Literal["learning", "review", "new"]]
        ] = []
        for card in uow.session_cards.get_many(
            user_id,
            tuple(inputs.card_ids),
        ):
            if card.id in inputs.excluded_ids or card.state not in allowed:
                continue
            category: Literal["learning", "review", "new"] = (
                "new"
                if card.state is State.NEW
                else "learning"
                if card.state in (State.LEARNING, State.RELEARNING)
                else "review"
            )
            picked.append((card, category))
        return self._candidates_from_picked(
            uow,
            user_id,
            picked[:_QUEUE_FETCH_LIMIT],
            inputs,
        )

    def _candidates_from_picked(
        self,
        uow: SessionUnitOfWork,
        user_id: UserId,
        picked: Sequence[tuple[Card, Literal["learning", "review", "new"]]],
        inputs: _PlanInputs,
    ) -> list[QueueCandidate]:
        importances = self._resolve_importances(
            uow,
            user_id,
            [card.id for card, _category in picked],
        )
        candidates = [
            QueueCandidate(
                card=card,
                category=category,
                importance_tier=importances[card.id].tier,
                importance_value=importances[card.id].value_tenths,
            )
            for card, category in picked
        ]
        return _with_importance_values(candidates, inputs.branch_importance)

    def stream_queue(
        self,
        user_id: UserId,
        scope: SessionScope,
        *,
        now: datetime | None = None,
        mode: ReviewStreamMode = "standard",
        limit: int | None = None,
    ) -> ReviewStream:
        """Build the read-only review stream without creating a session."""
        as_of = now or self._clock.now_utc()
        display: DisplayOrder | None = None
        if mode == "standard":
            with self._uow() as uow:
                display = self._resolve_display_order(uow, user_id, scope)
        settings = SessionSettings(display_order=display)
        candidates, day = self.stream_candidates(
            user_id,
            scope,
            settings,
            now=as_of,
            mode=mode,
        )
        ordered = order_candidates(
            candidates,
            settings,
            stream_seed(user_id, day),
        )
        counts = ReviewStreamCounts(
            learning=sum(
                1 for candidate in ordered if candidate.category == "learning"
            ),
            review=sum(
                1 for candidate in ordered if candidate.category == "review"
            ),
            new=sum(1 for candidate in ordered if candidate.category == "new"),
            total=len(ordered),
        )
        visible = ordered if limit is None else ordered[:limit]
        contents = self._content.card_contents(
            user_id,
            tuple(candidate.card.id for candidate in visible),
        )
        items: list[ReviewStreamItem] = []
        for candidate in visible:
            content = contents.get(candidate.card.id)
            if content is None:
                continue
            items.append(
                ReviewStreamItem(
                    card=candidate.card,
                    content=content,
                    importance_tier=candidate.importance_tier,
                    importance_value=(
                        int(candidate.importance_value)
                        if candidate.importance_value is not None
                        else int(
                            _TIER_DEFAULT_VALUES.get(
                                candidate.importance_tier,
                                20.0,
                            )
                        )
                    ),
                    category=candidate.category,
                )
            )
        return ReviewStream(
            items=tuple(items),
            counts=counts,
            as_of=as_of,
            study_day=day,
        )

    # -- lifecycle ---------------------------------------------------------

    def start_session(
        self,
        user_id: UserId,
        command: StartSessionCommand,
    ) -> SessionState:
        weighted = (
            command.weights is not None or command.weight_profile_id is not None
        )
        if (
            not weighted
            and not command.filtered
            and command.settings.display_order is None
        ):
            with self._uow() as uow:
                display = self._resolve_display_order(
                    uow,
                    user_id,
                    command.scope,
                )
            if display is not None:
                command = replace(
                    command,
                    settings=replace(command.settings, display_order=display),
                )
        if weighted:
            return self._start_weighted(user_id, command)
        if command.filtered:
            return self._start_filtered(user_id, command)
        return self._start_normal(user_id, command)

    def _start_normal(
        self,
        user_id: UserId,
        command: StartSessionCommand,
        *,
        extra_coverage: Mapping[str, object] | None = None,
    ) -> SessionState:
        now = self._clock.now_utc()
        seed = command.seed if command.seed is not None else secrets.randbits(62)
        ahead_days = command.ahead_horizon_days if command.start_ahead else None
        due_candidates, ahead_candidates, day = self._plan(
            user_id,
            command.scope,
            command.settings,
            now=now,
            seed=seed,
            ahead_horizon_days=ahead_days,
            ahead_target_count=command.ahead_target_count,
        )
        if command.target_count is not None:
            due_candidates = due_candidates[: command.target_count]
            remaining = command.target_count - len(due_candidates)
            ahead_candidates = ahead_candidates[: max(0, remaining)]
        ordered = (
            order_candidates(due_candidates, command.settings, seed)
            + ahead_candidates
        )
        if not ordered:
            raise EmptySessionScope()
        coverage: dict[str, object] = {
            "cards": len(ordered),
            "learning": sum(1 for item in ordered if item.category == "learning"),
            "review": sum(1 for item in ordered if item.category == "review"),
            "new": sum(1 for item in ordered if item.category == "new"),
            "ahead": len(ahead_candidates),
        }
        if extra_coverage:
            coverage.update(extra_coverage)
        if command.target_count is not None:
            coverage["requested_target"] = command.target_count
            coverage["effective_target"] = len(ordered)
        if ahead_candidates:
            coverage["ahead_horizon_days"] = command.ahead_horizon_days
            coverage["ahead_target"] = command.ahead_target_count
        allow_ahead = command.allow_ahead or command.start_ahead
        limit_pool_policy = (
            self._content.limit_pool_policy(
                user_id,
                selected_deck_id=command.scope.deck_ids[0],
                include_subdecks=command.scope.include_subdecks,
            )
            if command.scope.is_single_deck
            else None
        )
        composition = _SetComposition(
            filtered=False,
            weighted=False,
            target_count=command.target_count,
            weights={},
            weight_profile_id=None,
            allow_ahead=allow_ahead,
            ahead_horizon_days=command.ahead_horizon_days,
            ahead_target_count=command.ahead_target_count,
        )
        session_id = uuid4()
        session = ReviewSession(
            id=session_id,
            user_id=user_id,
            mode="normal",
            allow_ahead=allow_ahead,
            scope_schema_version=SCOPE_SCHEMA_VERSION,
            scope_json=command.scope.to_json(),
            settings_schema_version=SETTINGS_SCHEMA_VERSION,
            settings_json=_settings_json(
                command.settings,
                seed,
                composition,
                limit_pool_policy=limit_pool_policy,
            ),
            seed=seed,
            target_count=command.target_count,
            coverage_json=coverage,
            queue_as_of=now,
            status="active",
            ended_reason=None,
            created_at=now,
            updated_at=now,
            ended_at=None,
        )
        items = tuple(
            SessionItem(
                id=uuid4(),
                user_id=user_id,
                session_id=session_id,
                card_id=candidate.card.id,
                source_kind=candidate.source_kind,
                status="planned",
                log_id=None,
                ordinal=ordinal,
                original_due=candidate.card.due,
                study_day=day,
                created_at=now,
                updated_at=now,
                reviewed_at=None,
            )
            for ordinal, candidate in enumerate(ordered)
        )
        self._persist_new_session(user_id, session, items, now=now)
        return self.get_session_state(user_id, session_id)

    def _start_filtered(
        self,
        user_id: UserId,
        command: StartSessionCommand,
    ) -> SessionState:
        if command.allow_ahead or command.start_ahead:
            raise InvalidScope("filtered sets already include every matching card")
        now = self._clock.now_utc()
        seed = command.seed if command.seed is not None else secrets.randbits(62)
        scope_ids = self._content.scope_card_ids(
            user_id,
            command.scope.to_card_filter(),
        )
        suspended_ids = self._content.suspended_card_ids(user_id, scope_ids)
        excluded_ids = suspended_ids | self._content.buried_card_ids(
            user_id,
            scope_ids,
        )
        with self._uow() as uow:
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            day = user_settings.calendar.study_day(now)
            cards = (
                uow.session_cards.get_many(user_id, tuple(scope_ids))
                if scope_ids
                else ()
            )
            allowed_states = {State.REVIEW, State.LEARNING, State.RELEARNING}
            if command.scope.include_new:
                allowed_states.add(State.NEW)
            eligible = [
                card
                for card in cards
                if card.state in allowed_states and card.id not in excluded_ids
            ]
            importances = self._resolve_importances(
                uow,
                user_id,
                [card.id for card in eligible],
            )
            candidates = [
                QueueCandidate(
                    card=card,
                    category=(
                        "new"
                        if card.state is State.NEW
                        else "learning"
                        if card.state in (State.LEARNING, State.RELEARNING)
                        else "review"
                    ),
                    importance_tier=importances[card.id].tier,
                    importance_value=importances[card.id].value_tenths,
                    source_kind="filtered",
                )
                for card in eligible
            ]
        if not candidates:
            raise EmptySessionScope()
        if command.target_count is not None:
            candidates = candidates[: command.target_count]
        ordered = order_candidates(candidates, command.settings, seed)
        if not ordered:
            raise EmptySessionScope()
        coverage: dict[str, object] = {
            "cards": len(ordered),
            "filtered": len(ordered),
            "learning": sum(1 for item in ordered if item.category == "learning"),
            "review": sum(1 for item in ordered if item.category == "review"),
            "new": sum(1 for item in ordered if item.category == "new"),
        }
        if command.target_count is not None:
            coverage["requested_target"] = command.target_count
            coverage["effective_target"] = len(ordered)
        composition = _SetComposition(
            filtered=True,
            weighted=False,
            target_count=command.target_count,
            weights={},
            weight_profile_id=None,
            allow_ahead=False,
            ahead_horizon_days=command.ahead_horizon_days,
            ahead_target_count=command.ahead_target_count,
        )
        session_id = uuid4()
        session = ReviewSession(
            id=session_id,
            user_id=user_id,
            mode="filtered",
            allow_ahead=False,
            scope_schema_version=SCOPE_SCHEMA_VERSION,
            scope_json=command.scope.to_json(),
            settings_schema_version=SETTINGS_SCHEMA_VERSION,
            settings_json=_settings_json(command.settings, seed, composition),
            seed=seed,
            target_count=command.target_count,
            coverage_json=coverage,
            queue_as_of=now,
            status="active",
            ended_reason=None,
            created_at=now,
            updated_at=now,
            ended_at=None,
        )
        items = tuple(
            SessionItem(
                id=uuid4(),
                user_id=user_id,
                session_id=session_id,
                card_id=candidate.card.id,
                source_kind="filtered",
                status="planned",
                log_id=None,
                ordinal=ordinal,
                original_due=candidate.card.due,
                study_day=day,
                created_at=now,
                updated_at=now,
                reviewed_at=None,
            )
            for ordinal, candidate in enumerate(ordered)
        )
        self._persist_new_session(user_id, session, items, now=now)
        return self.get_session_state(user_id, session_id)

    def _persist_new_session(
        self,
        user_id: UserId,
        session: ReviewSession,
        items: Sequence[SessionItem],
        *,
        now: datetime,
    ) -> None:
        with self._uow() as uow:
            existing = uow.sessions.get_active(user_id)
            if existing is not None:
                # ADR 0045: starting a set pauses the running one, so its
                # progress survives and it stays resumable. It is never
                # abandoned by another set starting.
                uow.sessions.save(
                    user_id,
                    replace(
                        existing,
                        status="paused",
                        ended_reason=None,
                        updated_at=now,
                    ),
                )
            uow.sessions.add(user_id, session)
            uow.session_items.add_many(user_id, items)
            uow.commit()

    def _explicit_weights(
        self,
        user_id: UserId,
        command: StartSessionCommand,
        deck_by_id: Mapping[UUID, object],
    ) -> dict[UUID, int]:
        explicit: dict[UUID, int] = {}
        if command.weight_profile_id is not None:
            profile = self._content.get_weight_profile(
                user_id,
                command.weight_profile_id,
            )
            explicit.update(profile.weights)
        if command.weights is not None:
            for deck_id, weight in command.weights.items():
                if deck_id not in deck_by_id:
                    raise DeckNotFound(deck_id)
                if (
                    not isinstance(weight, int)
                    or isinstance(weight, bool)
                    or not 0 <= weight <= 1000
                ):
                    raise InvalidScope("deck weights must be integer tenths 0..1000")
                explicit[deck_id] = weight
        return explicit

    def _start_weighted(
        self,
        user_id: UserId,
        command: StartSessionCommand,
    ) -> SessionState:
        target = command.target_count
        if target is None or target < 1:
            raise InvalidScope("weighted review requires a positive target count")
        scope = command.scope

        now = self._clock.now_utc()
        seed = command.seed if command.seed is not None else secrets.randbits(62)
        decks = self._content.list_decks(user_id)
        deck_by_id = {deck.id: deck for deck in decks}
        explicit = self._explicit_weights(user_id, command, deck_by_id)

        if command.filtered:
            return self._start_filtered_weighted(
                user_id,
                command,
                target=target,
                now=now,
                seed=seed,
                decks=decks,
                explicit=explicit,
            )

        if not scope.deck_ids:
            raise InvalidScope("weighted review requires selected decks")
        if scope.tag or scope.group_id or scope.card_ids or scope.query:
            raise InvalidScope("weighted review scope is deck-only unless filtered")

        selected = list(dict.fromkeys(scope.deck_ids))
        for deck_id in selected:
            if deck_id not in deck_by_id:
                raise DeckNotFound(deck_id)
        parents = {deck.id: deck.parent_id for deck in decks}

        def is_ancestor(ancestor: UUID, deck_id: UUID) -> bool:
            current = parents.get(deck_id)
            seen: set[UUID] = set()
            while current is not None and current not in seen:
                if current == ancestor:
                    return True
                seen.add(current)
                current = parents.get(current)
            return False

        for index, first in enumerate(selected):
            for second in selected[index + 1 :]:
                if is_ancestor(first, second) or is_ancestor(second, first):
                    raise InvalidScope(
                        "selected weighted decks must not overlap"
                    )

        resolved = resolve_deck_weights(
            selected,
            {
                deck.id: DeckInfo(deck.id, deck.parent_id)
                for deck in decks
            },
            explicit,
        )
        positive = {
            deck_id: weight
            for deck_id, weight in resolved.items()
            if weight > 0
        }
        bucket_scope = {
            deck_id: set(
                self._content.scope_card_ids(
                    user_id,
                    CardFilter(
                        deck_ids=(deck_id,),
                        include_subdecks=scope.include_subdecks,
                    ),
                )
            )
            for deck_id in positive
        }

        suspended_ids = self._content.suspended_card_ids(
            user_id,
            tuple(set().union(*bucket_scope.values())) if bucket_scope else (),
        )
        excluded_ids = suspended_ids | (
            self._content.buried_card_ids(
                user_id,
                tuple(set().union(*bucket_scope.values())) if bucket_scope else (),
            )
            if bucket_scope
            else set()
        )
        with self._uow() as uow:
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            day = user_settings.calendar.study_day(now)
            review_due_before = _review_due_before(
                user_settings.calendar,
                day,
            )
            presets = list(uow.presets.list_for_user(user_id))
            allowances: dict[UUID, int] = {}
            due_by_bucket: dict[UUID, dict[UUID, list[Card]]] = {
                deck_id: {} for deck_id in positive
            }
            learning_by_bucket: dict[UUID, list[Card]] = {
                deck_id: [] for deck_id in positive
            }

            def bucket_for(card: Card) -> UUID | None:
                for bucket_id, ids in bucket_scope.items():
                    if card.id in ids:
                        return bucket_id
                return None

            for preset in presets:
                # Per-deck limits are applied to the candidate pool below, so
                # the allocator itself sees no preset budget.
                allowances[preset.id] = 1_000_000
                reviews = uow.cards.list_due_cards(
                    user_id,
                    now_utc=review_due_before,
                    states=(State.REVIEW,),
                    preset_id=preset.id,
                    limit=_QUEUE_FETCH_LIMIT,
                )
                for card in reviews:
                    if card.id in excluded_ids:
                        continue
                    bucket_id = bucket_for(card)
                    if bucket_id is not None:
                        due_by_bucket[bucket_id].setdefault(preset.id, []).append(card)
                learning = uow.cards.list_due_cards(
                    user_id,
                    now_utc=now,
                    states=(State.LEARNING, State.RELEARNING),
                    preset_id=preset.id,
                    limit=_QUEUE_FETCH_LIMIT,
                )
                for card in learning:
                    if card.id in excluded_ids:
                        continue
                    bucket_id = bucket_for(card)
                    if bucket_id is not None:
                        learning_by_bucket[bucket_id].append(card)

            # Weighted study has no single top deck, so subtree pools do not apply.
            budgets = self._deck_budgets(uow, user_id, day).by_deck
            review_cards = [
                card
                for bucket_cards in due_by_bucket.values()
                for cards in bucket_cards.values()
                for card in cards
            ]
            deck_map = (
                uow.card_definitions.card_deck_map(
                    user_id,
                    tuple(card.id for card in review_cards),
                )
                if review_cards
                else {}
            )
            for bucket_cards in due_by_bucket.values():
                for preset_id, cards in bucket_cards.items():
                    kept: list[Card] = []
                    for card in cards:
                        card_deck_id = deck_map.get(card.id)
                        budget = (
                            budgets.get(card_deck_id)
                            if card_deck_id is not None
                            else None
                        )
                        if budget is not None:
                            if budget.review_remaining <= 0:
                                continue
                            budget.review_remaining -= 1
                        kept.append(card)
                    bucket_cards[preset_id] = kept

            buckets = [
                WeightedBucket(
                    deck_id=deck_id,
                    weight_tenths=positive[deck_id],
                    due_counts={
                        preset_id: len(cards)
                        for preset_id, cards in due_by_bucket[deck_id].items()
                    },
                )
                for deck_id in positive
            ]
            allocation = allocate_weighted(target, buckets, allowances)
            selected_review: list[Card] = []
            for bucket_allocation in allocation.buckets:
                for preset_id, count in bucket_allocation.by_preset.items():
                    selected_review.extend(
                        due_by_bucket[bucket_allocation.deck_id].get(
                            preset_id,
                            [],
                        )[:count]
                    )
            learning_cards = [
                card
                for cards in learning_by_bucket.values()
                for card in cards
            ]
            weighted_cards = [*selected_review, *learning_cards]
            importances = self._resolve_importances(
                uow,
                user_id,
                [card.id for card in weighted_cards],
            )
            review_candidates = [
                QueueCandidate(
                    card=card,
                    category="review",
                    importance_tier=importances[card.id].tier,
                    importance_value=importances[card.id].value_tenths,
                    weight=float(importances[card.id].value_tenths),
                    source_kind="weighted",
                )
                for card in selected_review
            ]
            learning_candidates = [
                QueueCandidate(
                    card=card,
                    category="learning",
                    importance_tier=importances[card.id].tier,
                    importance_value=importances[card.id].value_tenths,
                    weight=float(importances[card.id].value_tenths),
                    source_kind="weighted",
                )
                for card in learning_cards
            ]
            ahead_candidates: list[QueueCandidate] = []
            remaining_target = max(0, target - len(review_candidates))
            if command.start_ahead and remaining_target > 0:
                horizon_end = local_day_end(
                    now,
                    command.ahead_horizon_days,
                    user_settings.calendar.tz,
                )
                selected_ids = {
                    candidate.card.id
                    for candidate in learning_candidates + review_candidates
                }
                all_bucket_ids = tuple(
                    card_id
                    for ids in bucket_scope.values()
                    for card_id in ids
                )
                all_cards = (
                    uow.session_cards.get_many(user_id, all_bucket_ids)
                    if all_bucket_ids
                    else ()
                )
                ahead_by_bucket: dict[UUID, dict[UUID, list[Card]]] = {
                    deck_id: {} for deck_id in positive
                }
                for card in all_cards:
                    if card.id in selected_ids:
                        continue
                    if not ahead_eligible(card, now, horizon_end):
                        continue
                    bucket_id = bucket_for(card)
                    if bucket_id is None:
                        continue
                    ahead_by_bucket[bucket_id].setdefault(
                        card.preset_id,
                        [],
                    ).append(card)
                ahead_buckets = [
                    WeightedBucket(
                        deck_id=deck_id,
                        weight_tenths=positive[deck_id],
                        due_counts={
                            preset_id: len(cards)
                            for preset_id, cards in ahead_by_bucket[deck_id].items()
                        },
                    )
                    for deck_id in positive
                ]
                ahead_allocation = allocate_weighted(
                    remaining_target,
                    ahead_buckets,
                    {
                        preset_id: 1_000_000
                        for preset_id in allowances
                    },
                )
                selected_ahead: list[Card] = []
                for bucket_allocation in ahead_allocation.buckets:
                    for preset_id, count in bucket_allocation.by_preset.items():
                        selected_ahead.extend(
                            ahead_by_bucket[bucket_allocation.deck_id].get(
                                preset_id,
                                [],
                            )[:count]
                        )
                ahead_importances = self._resolve_importances(
                    uow,
                    user_id,
                    [card.id for card in selected_ahead],
                )
                ahead_candidates = order_ahead(
                    [
                        QueueCandidate(
                            card=card,
                            category="review",
                            importance_tier=ahead_importances[card.id].tier,
                            importance_value=(
                                ahead_importances[card.id].value_tenths
                            ),
                            weight=float(
                                ahead_importances[card.id].value_tenths
                            ),
                            source_kind="ahead",
                        )
                        for card in selected_ahead
                    ],
                    command.settings,
                    seed,
                    user_settings.calendar.tz,
                )
            coverage: dict[str, object] = {
                "cards": (
                    len(review_candidates)
                    + len(learning_candidates)
                    + len(ahead_candidates)
                ),
                "learning": len(learning_candidates),
                "weighted": len(review_candidates),
                "ahead": len(ahead_candidates),
                "requested_target": target,
                # Learning cards are shown outside the target; remember which
                # items they became so add_ahead does not count them as slots.
                "learning_card_ids": [
                    str(candidate.card.id) for candidate in learning_candidates
                ],
                "effective_target": allocation.effective_target,
                "allocated": allocation.allocated,
                "unallocated": allocation.unallocated,
                "decks": [
                    {
                        "deck_id": str(bucket.deck_id),
                        "weight_tenths": bucket.weight_tenths,
                        "eligible": bucket.eligible,
                        "allocated": bucket.allocated,
                        "shortfall": bucket.shortfall,
                    }
                    for bucket in allocation.buckets
                ],
            }
            if ahead_candidates:
                coverage["ahead_horizon_days"] = command.ahead_horizon_days
                coverage["ahead_target"] = remaining_target

        candidates = learning_candidates + review_candidates
        ordered_all = order_candidates(candidates, command.settings, seed)
        review_limit = command.settings.review_limit
        if review_limit is not None:
            kept_candidates: list[QueueCandidate] = []
            reviews_kept = 0
            for candidate in ordered_all:
                if candidate.category == "review":
                    if reviews_kept >= review_limit:
                        continue
                    reviews_kept += 1
                kept_candidates.append(candidate)
            ordered_all = kept_candidates
            coverage["weighted"] = reviews_kept
        ordered = ordered_all + ahead_candidates
        if not ordered:
            raise EmptySessionScope()
        coverage["cards"] = len(ordered)

        allow_ahead = command.allow_ahead or command.start_ahead
        composition = _SetComposition(
            filtered=False,
            weighted=True,
            target_count=target,
            weights=resolved,
            weight_profile_id=command.weight_profile_id,
            allow_ahead=allow_ahead,
            ahead_horizon_days=command.ahead_horizon_days,
            ahead_target_count=command.ahead_target_count,
        )
        session_id = uuid4()
        session = ReviewSession(
            id=session_id,
            user_id=user_id,
            mode="weighted",
            allow_ahead=allow_ahead,
            scope_schema_version=SCOPE_SCHEMA_VERSION,
            scope_json=command.scope.to_json(),
            settings_schema_version=SETTINGS_SCHEMA_VERSION,
            settings_json=_settings_json(command.settings, seed, composition),
            seed=seed,
            target_count=target,
            coverage_json=coverage,
            queue_as_of=now,
            status="active",
            ended_reason=None,
            created_at=now,
            updated_at=now,
            ended_at=None,
        )
        items = tuple(
            SessionItem(
                id=uuid4(),
                user_id=user_id,
                session_id=session_id,
                card_id=candidate.card.id,
                source_kind=candidate.source_kind,
                status="planned",
                log_id=None,
                ordinal=ordinal,
                original_due=candidate.card.due,
                study_day=day,
                created_at=now,
                updated_at=now,
                reviewed_at=None,
            )
            for ordinal, candidate in enumerate(ordered)
        )
        self._persist_new_session(user_id, session, items, now=now)
        return self.get_session_state(user_id, session_id)

    def _start_filtered_weighted(
        self,
        user_id: UserId,
        command: StartSessionCommand,
        *,
        target: int,
        now: datetime,
        seed: int,
        decks: Sequence[Deck],
        explicit: Mapping[UUID, int],
    ) -> SessionState:
        """Allocate a weighted target over the filtered universe's branches.

        ADR 0045 lifts ADR 0015's filtered + weighted exclusion. Eligible
        REVIEW cards are grouped by the first-level deck branch they belong to
        (the selected decks when the scope is deck-only, otherwise the
        top-level ancestor of each card's deck). NEW cards stay outside a
        weighted allocation; learning cards are shown outside it.
        """
        if command.allow_ahead or command.start_ahead:
            raise InvalidScope("filtered sets already include every matching card")
        scope = command.scope
        scope_ids = self._content.scope_card_ids(
            user_id,
            scope.to_card_filter(),
        )
        deck_by_id = {deck.id: deck for deck in decks}
        parents = {deck.id: deck.parent_id for deck in decks}
        deck_only = bool(scope.deck_ids) and not (
            scope.tag or scope.group_id or scope.card_ids or scope.query
        )
        if deck_only:
            selected = list(dict.fromkeys(scope.deck_ids))
            for deck_id in selected:
                if deck_id not in deck_by_id:
                    raise DeckNotFound(deck_id)

            def is_ancestor(ancestor: UUID, deck_id: UUID) -> bool:
                current = parents.get(deck_id)
                seen: set[UUID] = set()
                while current is not None and current not in seen:
                    if current == ancestor:
                        return True
                    seen.add(current)
                    current = parents.get(current)
                return False

            for index, first in enumerate(selected):
                for second in selected[index + 1 :]:
                    if is_ancestor(first, second) or is_ancestor(second, first):
                        raise InvalidScope("selected weighted decks must not overlap")

        with self._uow() as uow:
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            day = user_settings.calendar.study_day(now)
            cards = (
                uow.session_cards.get_many(user_id, tuple(scope_ids))
                if scope_ids
                else ()
            )
            importances = self._resolve_importances(
                uow,
                user_id,
                [card.id for card in cards],
            )
        if not cards:
            raise EmptySessionScope()

        active_ids = self._content.active_card_ids(
            user_id,
            tuple(card.id for card in cards),
        )
        excluded_ids = self._content.suspended_card_ids(
            user_id,
            tuple(card.id for card in cards),
        ) | self._content.buried_card_ids(
            user_id,
            tuple(card.id for card in cards),
        )
        contexts = self._content.card_contexts(
            user_id,
            tuple(card.id for card in cards),
        )

        def branch_for(deck_id: UUID) -> UUID:
            if deck_only:
                current: UUID | None = deck_id
                visited: set[UUID] = set()
                while current is not None and current not in visited:
                    if current in scope.deck_ids:
                        return current
                    visited.add(current)
                    current = parents.get(current)
                return deck_id
            current = deck_id
            visited = set()
            while current in parents and current not in visited:
                visited.add(current)
                parent = parents[current]
                if parent is None:
                    break
                current = parent
            return current

        bucket_ids: list[UUID] = []
        review_by_bucket: dict[UUID, dict[UUID, list[Card]]] = {}
        learning_by_bucket: dict[UUID, list[Card]] = {}
        for card in sorted(cards, key=lambda item: (item.due, str(item.id))):
            if card.id not in active_ids or card.id in excluded_ids:
                continue
            if card.state is not State.REVIEW:
                if card.state not in (State.LEARNING, State.RELEARNING):
                    continue
            context = contexts.get(card.id)
            if context is None:
                continue
            bucket_id = branch_for(context.deck_id)
            if bucket_id not in bucket_ids:
                bucket_ids.append(bucket_id)
            if card.state is State.REVIEW:
                review_by_bucket.setdefault(bucket_id, {}).setdefault(
                    card.preset_id,
                    [],
                ).append(card)
            else:
                learning_by_bucket.setdefault(bucket_id, []).append(card)

        if deck_only:
            # Every selected deck is a bucket, even when it has no eligible
            # member; the allocation then reports it as a shortfall.
            bucket_ids = selected
            relevant = selected
        else:
            if not bucket_ids:
                raise EmptySessionScope()
            relevant = bucket_ids
        resolved = resolve_deck_weights(
            relevant,
            {deck.id: DeckInfo(deck.id, deck.parent_id) for deck in decks},
            explicit,
        )
        positive = {
            deck_id: weight
            for deck_id, weight in resolved.items()
            if weight > 0
        }
        if not positive:
            raise InvalidScope("at least one deck must have a positive weight")
        buckets = [
            WeightedBucket(
                deck_id=deck_id,
                weight_tenths=weight,
                due_counts={
                    preset_id: len(preset_cards)
                    for preset_id, preset_cards in review_by_bucket.get(
                        deck_id, {}
                    ).items()
                },
            )
            for deck_id, weight in positive.items()
        ]
        preset_ids = {
            preset_id
            for deck_id in positive
            for preset_id in review_by_bucket.get(deck_id, {})
        }
        allocation = allocate_weighted(
            target,
            buckets,
            {preset_id: 1_000_000 for preset_id in preset_ids},
        )
        selected_review: list[Card] = []
        for bucket_allocation in allocation.buckets:
            for preset_id, count in bucket_allocation.by_preset.items():
                selected_review.extend(
                    review_by_bucket
                    .get(bucket_allocation.deck_id, {})
                    .get(preset_id, [])[:count]
                )
        learning_cards = [
            card
            for deck_id in positive
            for card in learning_by_bucket.get(deck_id, [])
        ]
        review_candidates = [
            QueueCandidate(
                card=card,
                category="review",
                importance_tier=importances[card.id].tier,
                importance_value=importances[card.id].value_tenths,
                weight=float(importances[card.id].value_tenths),
                source_kind="filtered",
            )
            for card in selected_review
        ]
        learning_candidates = [
            QueueCandidate(
                card=card,
                category="learning",
                importance_tier=importances[card.id].tier,
                importance_value=importances[card.id].value_tenths,
                weight=float(importances[card.id].value_tenths),
                source_kind="filtered",
            )
            for card in learning_cards
        ]
        candidates = learning_candidates + review_candidates
        ordered = order_candidates(candidates, command.settings, seed)
        if not ordered:
            raise EmptySessionScope()
        coverage: dict[str, object] = {
            "cards": len(ordered),
            "filtered": len(ordered),
            "learning": len(learning_candidates),
            "weighted": len(review_candidates),
            "requested_target": target,
            "effective_target": allocation.effective_target,
            "allocated": allocation.allocated,
            "unallocated": allocation.unallocated,
            "decks": [
                {
                    "deck_id": str(bucket.deck_id),
                    "weight_tenths": bucket.weight_tenths,
                    "eligible": bucket.eligible,
                    "allocated": bucket.allocated,
                    "shortfall": bucket.shortfall,
                }
                for bucket in allocation.buckets
            ],
        }
        composition = _SetComposition(
            filtered=True,
            weighted=True,
            target_count=target,
            weights=resolved,
            weight_profile_id=command.weight_profile_id,
            allow_ahead=False,
            ahead_horizon_days=command.ahead_horizon_days,
            ahead_target_count=command.ahead_target_count,
        )
        session_id = uuid4()
        session = ReviewSession(
            id=session_id,
            user_id=user_id,
            mode="filtered",
            allow_ahead=False,
            scope_schema_version=SCOPE_SCHEMA_VERSION,
            scope_json=scope.to_json(),
            settings_schema_version=SETTINGS_SCHEMA_VERSION,
            settings_json=_settings_json(command.settings, seed, composition),
            seed=seed,
            target_count=target,
            coverage_json=coverage,
            queue_as_of=now,
            status="active",
            ended_reason=None,
            created_at=now,
            updated_at=now,
            ended_at=None,
        )
        items = tuple(
            SessionItem(
                id=uuid4(),
                user_id=user_id,
                session_id=session_id,
                card_id=candidate.card.id,
                source_kind=candidate.source_kind,
                status="planned",
                log_id=None,
                ordinal=ordinal,
                original_due=candidate.card.due,
                study_day=day,
                created_at=now,
                updated_at=now,
                reviewed_at=None,
            )
            for ordinal, candidate in enumerate(ordered)
        )
        self._persist_new_session(user_id, session, items, now=now)
        return self.get_session_state(user_id, session_id)

    def get_active_state(self, user_id: UserId) -> SessionState | None:
        with self._uow() as uow:
            session = uow.sessions.get_active(user_id)
        if session is None:
            return None
        state = self.get_session_state(user_id, session.id)
        if state.session.status != "active":
            return None
        return state

    def _complete_session(
        self,
        uow: SessionUnitOfWork,
        session: ReviewSession,
        now: datetime,
    ) -> None:
        uow.sessions.save(
            session.user_id,
            replace(
                session,
                status="ended",
                ended_reason="completed",
                ended_at=now,
                updated_at=now,
            ),
        )

    def _reconcile(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        include_paused: bool = False,
    ) -> None:
        """Resolve planned items whose card no longer honours membership.

        ADR 0045: reconciliation runs when a set is opened or resumed. An
        active set reconciles whenever its state is read; a paused set is
        reconciled when it is resumed (so browsing history does not mutate it).
        Resolved items are dropped from the pending set (stored as skipped) so
        progress reflects what is actually left, and a set with no pending item
        completes.
        """
        statuses = ("active", "paused") if include_paused else ("active",)
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None or session.status not in statuses:
                return
            user_settings = uow.settings.get(user_id)
            review_due_before = now
            if user_settings is not None:
                calendar = user_settings.calendar
                review_due_before = _review_due_before(
                    calendar,
                    calendar.study_day(now),
                )
            items = [
                item
                for item in uow.session_items.list_for_session(
                    user_id,
                    session_id,
                )
                if item.status == "planned"
            ]
            if not items:
                counts = uow.session_items.counts(user_id, session_id)
                if counts.planned == 0:
                    self._complete_session(uow, session, now)
                    uow.commit()
                return
            card_ids = tuple({item.card_id for item in items})
            cards = {
                card.id: card
                for card in uow.session_cards.get_many(user_id, card_ids)
            }
        (
            active_card_ids,
            suspended_ids,
            buried_ids,
        ) = self._content.card_membership(user_id, card_ids)
        resolutions = resolve_pending_items(
            items,
            cards,
            now=now,
            review_due_before=review_due_before,
            queue_as_of=session.queue_as_of,
            active_card_ids=active_card_ids,
            suspended_card_ids=suspended_ids,
            buried_card_ids=buried_ids,
        )
        if not resolutions:
            return
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None or session.status not in statuses:
                return
            # Re-read membership inside the write transaction so a concurrent
            # unsuspend, restore, or reschedule drops only items whose card
            # still fails the check.
            current_items = {
                item.id: item
                for item in uow.session_items.list_for_session(
                    user_id, session_id
                )
                if item.status == "planned"
            }
            active_now = set(
                uow.card_definitions.card_deck_map(user_id, card_ids)
            )
            suspended_now = set(
                uow.card_suspensions.suspended_ids(user_id, card_ids)
            )
            fresh_cards = {
                card.id: card
                for card in uow.session_cards.get_many(user_id, card_ids)
            }
            skipped_any = False
            for resolution in resolutions:
                item = current_items.get(resolution.item_id)
                if item is None:
                    continue
                card = fresh_cards.get(item.card_id)
                if resolution.reason == "missing":
                    still_resolved = (
                        card is None or item.card_id not in active_now
                    )
                elif resolution.reason == "suspended":
                    still_resolved = item.card_id in suspended_now
                elif resolution.reason == "not_due":
                    if card is None:
                        still_resolved = True
                    else:
                        deadline = (
                            review_due_before
                            if card.state is State.REVIEW
                            else now
                        )
                        still_resolved = card.due > deadline
                elif resolution.reason == "reviewed_elsewhere":
                    still_resolved = (
                        card is not None
                        and card.last_review is not None
                        and card.last_review > session.queue_as_of
                    )
                else:
                    # Burials live outside this unit of work; the first pass is
                    # the only check available for them.
                    still_resolved = True
                if not still_resolved:
                    continue
                if uow.session_items.mark_skipped(
                    user_id,
                    resolution.item_id,
                    updated_at=now,
                ):
                    skipped_any = True
            if not skipped_any:
                return
            counts = uow.session_items.counts(user_id, session_id)
            if counts.planned == 0:
                self._complete_session(uow, session, now)
            uow.commit()

    def get_session_state(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> SessionState:
        cache_key = (user_id, session_id, include_deleted)
        generation = library_generation()
        cached = self._state_cache.get(cache_key)
        if cached is not None and cached[0] == generation:
            cached_calendar, cached_day = cached[1], cached[2]
            day_unchanged = (
                cached_calendar is None
                or cached_day
                == cached_calendar.study_day(self._clock.now_utc()).value
            )
            if day_unchanged:
                # No committed write or day rollover since this state was
                # built, so reconciliation would be a no-op.
                return cached[3]
        # Deleted sessions are frozen: the recycle bin reads their counts, but
        # browsing the bin must not reconcile or otherwise mutate them.
        if not include_deleted:
            self._reconcile(user_id, session_id)
        with self._uow() as uow:
            session = uow.sessions.get(
                user_id,
                session_id,
                include_deleted=include_deleted,
            )
            if session is None:
                raise SessionNotFound(session_id)
            items = tuple(uow.session_items.list_for_session(user_id, session_id))
            item_card_ids = [item.card_id for item in items]
            cards: dict[CardId, Card] = {
                card.id: card
                for card in uow.session_cards.get_many(user_id, item_card_ids)
            }
            importances = self._resolve_importances(
                uow,
                user_id,
                list(cards),
            )
            counts = uow.session_items.counts(user_id, session_id)
            settings = uow.settings.get(user_id)
            skipped: frozenset[CardId] = frozenset()
            calendar: StudyCalendar | None = None
            day_value: date | None = None
            if settings is not None:
                now = self._clock.now_utc()
                calendar = settings.calendar
                day_value = calendar.study_day(now).value
                skipped = frozenset(
                    self._skipped_ids_in(
                        uow,
                        user_id,
                        [
                            item.card_id
                            for item in items
                            if item.status == "planned"
                        ],
                        calendar=calendar,
                        now=now,
                    )
                )
        contents = self._content.card_contents(user_id, tuple(cards))
        queue_items: list[SessionQueueItem] = []
        for item in items:
            card = cards.get(item.card_id)
            content = contents.get(item.card_id)
            if card is None or content is None:
                continue
            resolution = importances.get(item.card_id)
            queue_items.append(
                SessionQueueItem(
                    item=item,
                    card=card,
                    content=content,
                    importance_tier=resolution.tier if resolution else 3,
                    importance_value=(
                        resolution.value_tenths if resolution else 20
                    ),
                )
            )
        state = SessionState(
            session=session,
            items=tuple(queue_items),
            counts=counts,
            skipped_card_ids=skipped,
        )
        if library_generation() == generation:
            self._state_cache[cache_key] = (generation, calendar, day_value, state)
        return state

    def state_after_review(
        self,
        user_id: UserId,
        session_id: UUID,
        card_id: UUID,
        *,
        expected_generation: int,
    ) -> SessionState:
        """Patch the last built state after one review instead of rebuilding it.

        Only valid when the cached state predates the review commit and no other
        write happened in between; any other write bumps the generation and the
        caller falls back to a full read.
        """
        cache_key = (user_id, session_id, False)
        cached = self._state_cache.get(cache_key)
        if cached is None or cached[0] != expected_generation:
            return self.get_session_state(user_id, session_id)
        cached_calendar, cached_day = cached[1], cached[2]
        if (
            cached_calendar is not None
            and cached_day
            != cached_calendar.study_day(self._clock.now_utc()).value
        ):
            return self.get_session_state(user_id, session_id)
        state = cached[3]
        card_key = CardId(card_id)
        with self._uow() as uow:
            item = uow.session_items.find_for_card(
                user_id,
                session_id,
                card_key,
            )
            card = uow.cards.get(user_id, card_key)
            session = uow.sessions.get(user_id, session_id)
            counts = uow.session_items.counts(user_id, session_id)
            settings = uow.settings.get(user_id)
            skipped: frozenset[CardId] = frozenset()
            calendar: StudyCalendar | None = None
            day_value: date | None = None
            if settings is not None:
                now = self._clock.now_utc()
                calendar = settings.calendar
                day_value = calendar.study_day(now).value
                skipped = frozenset(
                    self._skipped_ids_in(
                        uow,
                        user_id,
                        [
                            entry.item.card_id
                            for entry in state.items
                            if entry.item.status == "planned"
                        ],
                        calendar=calendar,
                        now=now,
                    )
                )
            resolution = (
                self._resolve_importances(uow, user_id, (card_key,)).get(
                    card_key
                )
                if card is not None
                else None
            )
        if item is None or card is None or session is None:
            return self.get_session_state(user_id, session_id)
        content = self._content.card_contents(user_id, (card_key,)).get(card_key)
        if content is None:
            return self.get_session_state(user_id, session_id)
        replaced = SessionQueueItem(
            item=item,
            card=card,
            content=content,
            importance_tier=resolution.tier if resolution else 3,
            importance_value=resolution.value_tenths if resolution else 20,
        )
        found = False
        items: list[SessionQueueItem] = []
        for entry in state.items:
            if entry.item.card_id == card_key:
                found = True
                items.append(replaced)
            else:
                items.append(entry)
        if not found:
            return self.get_session_state(user_id, session_id)
        patched = SessionState(
            session=session,
            items=tuple(items),
            counts=counts,
            skipped_card_ids=skipped,
        )
        current = library_generation()
        if current != expected_generation + 1:
            return self.get_session_state(user_id, session_id)
        self._state_cache[cache_key] = (current, calendar, day_value, patched)
        return patched

    def add_ahead(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        horizon_days: int = 1,
        target_count: int | None = None,
    ) -> SessionState:
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status != "active":
                raise SessionNotActive(session.status)
            if not session.allow_ahead:
                raise ScheduledAheadNotAllowed()
            if session.mode == "filtered":
                raise InvalidScope("filtered sessions cannot enter ahead mode")
        scope = session.scope
        deck_scopes: dict[UUID, set[CardId]] | None = None
        if session.mode == "weighted":
            raw_weights = session.settings_json.get("weights", {})
            if not isinstance(raw_weights, dict):
                raise InvalidScope("session weights are missing")
            positive: dict[UUID, int] = {}
            try:
                for key, value in raw_weights.items():
                    weight = int(value)
                    if weight > 0:
                        positive[UUID(str(key))] = weight
            except (TypeError, ValueError) as exc:
                raise InvalidScope("session weights are invalid") from exc
            if not positive:
                raise InvalidScope("session has no positive deck weights")
            deck_scopes = {
                deck_id: set(
                    self._content.scope_card_ids(
                        user_id,
                        CardFilter(
                            deck_ids=(deck_id,),
                            include_subdecks=scope.include_subdecks,
                        ),
                    )
                )
                for deck_id in positive
            }
            scope_ids: set[CardId] = set()
        else:
            positive = {}
            scope_ids = set(
                self._content.scope_card_ids(user_id, scope.to_card_filter())
            )

        now = self._clock.now_utc()
        ahead_scope_ids = (
            tuple(scope_ids)
            if scope_ids
            else tuple(
                {card_id for ids in (deck_scopes or {}).values() for card_id in ids}
            )
        )
        buried_ids = self._content.buried_card_ids(user_id, ahead_scope_ids)
        suspended_ids = self._content.suspended_card_ids(
            user_id, ahead_scope_ids
        )
        branch_importance: dict[UUID, int] = {}
        if (
            session.mode != "weighted"
            and len(scope.deck_ids) == 1
            and scope.tag is None
            and scope.group_id is None
            and not scope.card_ids
            and not scope.query
            and scope_ids
        ):
            branch_importance = self._content.card_branch_importance(
                user_id,
                scope.deck_ids[0],
                tuple(scope_ids),
            )
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status != "active":
                raise SessionNotActive(session.status)
            user_settings = uow.settings.get(user_id)
            if user_settings is None:
                raise SessionNotActive("user settings are missing")
            calendar = user_settings.calendar
            day = calendar.study_day(now)
            items = list(uow.session_items.list_for_session(user_id, session_id))
            existing_ids = (
                {item.card_id for item in items}
                | buried_ids
                | suspended_ids
            )
            horizon_end = local_day_end(now, horizon_days, calendar.tz)
            ahead: list[QueueCandidate] = []

            def candidates_for(
                selected_cards: Sequence[Card],
                branch: Mapping[UUID, int],
            ) -> list[QueueCandidate]:
                importances = self._resolve_importances(
                    uow,
                    user_id,
                    [card.id for card in selected_cards],
                )
                return _with_importance_values(
                    [
                        QueueCandidate(
                            card=card,
                            category="review",
                            importance_tier=importances[card.id].tier,
                            importance_value=(
                                importances[card.id].value_tenths
                            ),
                            source_kind="ahead",
                        )
                        for card in selected_cards
                    ],
                    branch,
                )

            if session.mode == "weighted":
                if deck_scopes is None or not positive:
                    raise InvalidScope("session weights are missing")
                coverage = (
                    session.coverage_json
                    if isinstance(session.coverage_json, dict)
                    else {}
                )
                raw_learning_ids = coverage.get("learning_card_ids", [])
                learning_ids = (
                    {str(value) for value in raw_learning_ids}
                    if isinstance(raw_learning_ids, list)
                    else set()
                )
                consumed = sum(
                    1
                    for item in items
                    if item.source_kind in ("weighted", "ahead")
                    and item.status != "skipped"
                    and str(item.card_id) not in learning_ids
                )
                target = session.target_count
                if target is None:
                    raise InvalidScope("weighted session has no target")
                remaining = max(0, target - consumed)
                if remaining <= 0:
                    raise EmptyAheadHorizon()
                all_ids = tuple(
                    card_id for ids in deck_scopes.values() for card_id in ids
                )
                all_cards = (
                    uow.session_cards.get_many(user_id, all_ids)
                    if all_ids
                    else ()
                )
                ahead_by_bucket: dict[UUID, dict[UUID, list[Card]]] = {
                    deck_id: {} for deck_id in positive
                }
                for card in all_cards:
                    if card.id in existing_ids:
                        continue
                    if not ahead_eligible(card, now, horizon_end):
                        continue
                    for deck_id, ids in deck_scopes.items():
                        if card.id in ids:
                            ahead_by_bucket[deck_id].setdefault(
                                card.preset_id,
                                [],
                            ).append(card)
                            break
                ahead_buckets = [
                    WeightedBucket(
                        deck_id=deck_id,
                        weight_tenths=positive[deck_id],
                        due_counts={
                            preset_id: len(cards)
                            for preset_id, cards in ahead_by_bucket[deck_id].items()
                        },
                    )
                    for deck_id in positive
                ]
                ahead_allowances = {
                    preset_id: 1_000_000
                    for bucket in ahead_buckets
                    for preset_id in bucket.due_counts
                }
                allocation = allocate_weighted(
                    remaining,
                    ahead_buckets,
                    ahead_allowances,
                )
                selected: list[Card] = []
                for bucket_allocation in allocation.buckets:
                    for preset_id, count in bucket_allocation.by_preset.items():
                        selected.extend(
                            ahead_by_bucket[bucket_allocation.deck_id].get(
                                preset_id,
                                [],
                            )[:count]
                        )
                ahead = order_ahead(
                    candidates_for(selected, {}),
                    session.settings,
                    session.seed,
                    calendar.tz,
                )
            else:
                cards = (
                    uow.session_cards.get_many(user_id, tuple(scope_ids))
                    if scope_ids
                    else ()
                )
                eligible = [
                    card
                    for card in cards
                    if card.id not in existing_ids
                    and ahead_eligible(card, now, horizon_end)
                ]
                ahead = order_ahead(
                    candidates_for(eligible, branch_importance),
                    session.settings,
                    session.seed,
                    calendar.tz,
                )
                if target_count is not None:
                    ahead = ahead[:target_count]

            if not ahead:
                raise EmptyAheadHorizon()
            next_ordinal = max((item.ordinal for item in items), default=-1) + 1
            new_items = tuple(
                SessionItem(
                    id=uuid4(),
                    user_id=user_id,
                    session_id=session_id,
                    card_id=candidate_item.card.id,
                    source_kind="ahead",
                    status="planned",
                    log_id=None,
                    ordinal=next_ordinal + index,
                    original_due=candidate_item.card.due,
                    study_day=day,
                    created_at=now,
                    updated_at=now,
                    reviewed_at=None,
                )
                for index, candidate_item in enumerate(ahead)
            )
            uow.session_items.add_many(user_id, new_items)
            coverage = dict(session.coverage_json)
            coverage["cards"] = int(coverage.get("cards", 0)) + len(new_items)
            coverage["ahead"] = int(coverage.get("ahead", 0)) + len(new_items)
            coverage["ahead_horizon_days"] = horizon_days
            coverage["ahead_horizon_end"] = horizon_end.isoformat()
            coverage["ahead_target"] = target_count
            uow.sessions.save(
                user_id,
                replace(
                    session,
                    coverage_json=coverage,
                    updated_at=now,
                ),
            )
            uow.commit()
        return self.get_session_state(user_id, session_id)

    def list_sessions(
        self,
        user_id: UserId,
        *,
        limit: int = 20,
        deleted: bool = False,
    ) -> Sequence[ReviewSession]:
        with self._uow() as uow:
            return tuple(
                uow.sessions.list_for_user(
                    user_id,
                    limit=limit,
                    deleted=deleted,
                )
            )

    def delete_session(self, user_id: UserId, session_id: UUID) -> None:
        """Move a session to the recycle bin.

        An active set is paused first so the one-active-session index is
        released; every other status is preserved. Items and logs stay put,
        which keeps ahead/filtered allowance tags and statistics intact.
        """
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(
                user_id,
                session_id,
                include_deleted=True,
            )
            if session is None:
                raise SessionNotFound(session_id)
            if session.deleted_at is not None:
                return
            if session.status == "active":
                session = replace(
                    session,
                    status="paused",
                    ended_reason=None,
                    updated_at=now,
                )
            uow.sessions.save(
                user_id,
                replace(session, deleted_at=now, updated_at=now),
            )
            uow.commit()

    def restore_session(self, user_id: UserId, session_id: UUID) -> None:
        """Return a recycle-bin session to history without changing status."""
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(
                user_id,
                session_id,
                include_deleted=True,
                for_update=True,
            )
            if session is None:
                raise SessionNotFound(session_id)
            if session.deleted_at is None:
                raise SessionNotDeleted(session_id)
            uow.sessions.save(
                user_id,
                replace(session, deleted_at=None, updated_at=now),
            )
            uow.commit()

    def purge_session(self, user_id: UserId, session_id: UUID) -> None:
        """Permanently remove a recycle-bin session and its item rows.

        Review logs are append-only and are deliberately left untouched.
        """
        with self._uow() as uow:
            session = uow.sessions.get(
                user_id,
                session_id,
                include_deleted=True,
                for_update=True,
            )
            if session is None:
                raise SessionNotFound(session_id)
            if session.deleted_at is None:
                raise SessionNotDeleted(session_id)
            uow.sessions.purge(user_id, session_id)
            uow.commit()

    def end_session(
        self,
        user_id: UserId,
        session_id: UUID,
        *,
        reason: str = "manual",
    ) -> SessionState:
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status in ("active", "paused"):
                uow.sessions.save(
                    user_id,
                    replace(
                        session,
                        status="ended",
                        ended_reason=reason,
                        ended_at=now,
                        updated_at=now,
                    ),
                )
                uow.commit()
        return self.get_session_state(user_id, session_id)

    def pause_session(self, user_id: UserId, session_id: UUID) -> SessionState:
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status != "active":
                raise SessionNotActive(session.status)
            uow.sessions.save(
                user_id,
                replace(session, status="paused", updated_at=now),
            )
            uow.commit()
        return self.get_session_state(user_id, session_id)

    def resume_session(self, user_id: UserId, session_id: UUID) -> SessionState:
        # Reconcile before activating: members satisfied outside the set (or
        # deleted/suspended/buried) are dropped, and a set with nothing left
        # completes instead of resuming empty.
        self._reconcile(user_id, session_id, include_paused=True)
        now = self._clock.now_utc()
        with self._uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status in ("ended", "abandoned"):
                # Reconciliation may have completed the set.
                pass
            elif session.status != "paused":
                raise SessionNotActive(session.status)
            else:
                active = uow.sessions.get_active(user_id)
                if active is not None and active.id != session_id:
                    # ADR 0045: one set runs at a time; the running one pauses
                    # instead of being abandoned.
                    uow.sessions.save(
                        user_id,
                        replace(
                            active,
                            status="paused",
                            ended_reason=None,
                            updated_at=now,
                        ),
                    )
                uow.sessions.save(
                    user_id,
                    replace(session, status="active", updated_at=now),
                )
                uow.commit()
        return self.get_session_state(user_id, session_id)

    def skip_item(self, user_id: UserId, item_id: UUID) -> SessionState:
        now = self._clock.now_utc()
        with self._uow() as uow:
            item = uow.session_items.get(user_id, item_id)
            if item is None:
                raise SessionItemNotFound(item_id)
            session = uow.sessions.get(user_id, item.session_id)
            if session is None:
                raise SessionNotFound(item.session_id)
            if session.status not in ("active", "paused"):
                raise SessionNotActive(session.status)
            if not uow.session_items.mark_skipped(
                user_id,
                item_id,
                updated_at=now,
            ):
                raise SessionItemNotPlanned(item_id)
            counts = uow.session_items.counts(user_id, session.id)
            if counts.planned == 0 and session.status == "active":
                uow.sessions.save(
                    user_id,
                    replace(
                        session,
                        status="ended",
                        ended_reason="completed",
                        ended_at=now,
                        updated_at=now,
                    ),
                )
            uow.commit()
            session_id = session.id
        return self.get_session_state(user_id, session_id)
