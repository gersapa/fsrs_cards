"""Session domain models and serialized scope/settings payloads."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.daily_limits import LimitPoolPolicy
from fsrs_cards_api.modules.content.importance import DEFAULT_TIER
from fsrs_cards_api.modules.content.models import (
    CardContent,
    CardFilter,
    NewGatherOrder,
    NewReviewOrder,
    NewSortOrder,
    PresetOptions,
    ReviewSortOrder,
)
from fsrs_cards_api.modules.content.rsd import RsdCondition

from .errors import InvalidSessionSettings

SessionMode = Literal["normal", "weighted", "filtered", "optimizer"]
SessionStatus = Literal["active", "paused", "ended", "abandoned"]
ItemKind = Literal["normal", "weighted", "ahead", "filtered", "optimizer"]
ItemStatus = Literal["planned", "reviewed", "skipped"]

SCOPE_SCHEMA_VERSION = 1
SETTINGS_SCHEMA_VERSION = 4

CategoryOrder = Literal["learning_review_new", "learning_merged"]
WithinCategoryOrder = Literal["importance_first", "due_first"]
RandomizationMode = Literal["off", "within_band", "exploration"]


@dataclass(frozen=True, slots=True)
class DisplayOrder:
    """A deck preset's Anki-style display-order defaults (ADR 0026).

    ``None`` on :class:`SessionSettings` keeps the legacy ADR 0012/0017
    ordering; a single-deck session resolves these values from its deck's
    preset options and stores them with the session.
    """

    new_gather_order: NewGatherOrder = "random_notes"
    new_sort_order: NewSortOrder = "order_gathered"
    new_review_order: NewReviewOrder = "after"
    interday_order: NewReviewOrder = "before"
    review_sort_order: ReviewSortOrder = "due_random"

    def __post_init__(self) -> None:
        if self.new_gather_order not in (
            "deck",
            "deck_random_notes",
            "ascending_position",
            "descending_position",
            "random_notes",
            "random_cards",
        ):
            raise InvalidSessionSettings("invalid new gather order")
        if self.new_sort_order not in (
            "card_type_order",
            "order_gathered",
            "card_type_random",
            "random_note_card_type",
            "random",
        ):
            raise InvalidSessionSettings("invalid new sort order")
        if self.new_review_order not in ("mix", "before", "after"):
            raise InvalidSessionSettings("invalid new/review order")
        if self.interday_order not in ("mix", "before", "after"):
            raise InvalidSessionSettings("invalid interday learning/review order")
        if self.review_sort_order not in (
            "due_random",
            "due_deck",
            "deck_due",
            "ascending_intervals",
            "descending_intervals",
            "easy_first",
            "difficult_first",
            "ascending_retrievability",
            "descending_retrievability",
            "random",
            "order_added",
            "latest_added",
        ):
            raise InvalidSessionSettings("invalid review sort order")

    @classmethod
    def from_preset_options(cls, options: PresetOptions) -> DisplayOrder:
        return cls(
            new_gather_order=options.new_gather_order,
            new_sort_order=options.new_sort_order,
            new_review_order=options.new_review_order,
            interday_order=options.interday_order,
            review_sort_order=options.review_sort_order,
        )

    def to_json(self) -> dict[str, str]:
        return {
            "new_gather_order": self.new_gather_order,
            "new_sort_order": self.new_sort_order,
            "new_review_order": self.new_review_order,
            "interday_order": self.interday_order,
            "review_sort_order": self.review_sort_order,
        }

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> DisplayOrder:
        return cls(
            new_gather_order=data.get("new_gather_order", "random_notes"),
            new_sort_order=data.get("new_sort_order", "order_gathered"),
            new_review_order=data.get("new_review_order", "after"),
            interday_order=data.get("interday_order", "before"),
            review_sort_order=data.get("review_sort_order", "due_random"),
        )


@dataclass(frozen=True, slots=True)
class QueueMeta:
    """App-owned ordering metadata loaded beside a queue candidate."""

    deck_id: UUID | None = None
    deck_path: tuple[tuple[int, str], ...] = ()
    note_id: UUID | None = None
    note_created_at: datetime | None = None
    template_key: str | None = None
    card_ordinal: int = 0


@dataclass(frozen=True, slots=True)
class SessionScope:
    deck_ids: tuple[UUID, ...] = ()
    include_subdecks: bool = True
    tag: str | None = None
    group_id: UUID | None = None
    card_ids: tuple[CardId, ...] = ()
    include_new: bool = True
    # Browser search expression, resolved by the content service. Unlike
    # ``tag`` (exact match), ``tag:parent`` also selects descendant tags.
    query: str | None = None
    # Derived RSD scope stored beside the query; older scope JSON lacks it.
    rsd: RsdCondition | None = None

    def to_json(self) -> dict[str, Any]:
        return {
            "schema_version": SCOPE_SCHEMA_VERSION,
            "deck_ids": [str(deck_id) for deck_id in self.deck_ids],
            "include_subdecks": self.include_subdecks,
            "tag": self.tag,
            "group_id": str(self.group_id) if self.group_id is not None else None,
            "card_ids": [str(card_id) for card_id in self.card_ids],
            "include_new": self.include_new,
            "query": self.query,
            "rsd": self.rsd.to_json() if self.rsd is not None else None,
        }

    def to_card_filter(self) -> CardFilter:
        return CardFilter(
            deck_ids=self.deck_ids,
            include_subdecks=self.include_subdecks,
            tag=self.tag,
            group_id=self.group_id,
            card_ids=self.card_ids,
            query=self.query,
            rsd=self.rsd,
        )

    @property
    def is_single_deck(self) -> bool:
        """Exactly one deck and no other selector (the pool-rule scope)."""
        return (
            len(self.deck_ids) == 1
            and self.tag is None
            and self.group_id is None
            and not self.card_ids
            and self.query is None
            and self.rsd is None
        )

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> SessionScope:
        rsd_data = data.get("rsd")
        return cls(
            deck_ids=tuple(UUID(str(value)) for value in data.get("deck_ids", ())),
            include_subdecks=bool(data.get("include_subdecks", True)),
            tag=str(data["tag"]) if data.get("tag") else None,
            group_id=UUID(str(data["group_id"])) if data.get("group_id") else None,
            card_ids=tuple(
                CardId(UUID(str(value))) for value in data.get("card_ids", ())
            ),
            include_new=bool(data.get("include_new", True)),
            query=str(data["query"]) if data.get("query") else None,
            rsd=(
                RsdCondition.from_json(rsd_data)
                if isinstance(rsd_data, Mapping)
                else None
            ),
        )


@dataclass(frozen=True, slots=True)
class SessionSettings:
    category_order: CategoryOrder = "learning_review_new"
    within_category_order: WithinCategoryOrder = "importance_first"
    randomization_mode: RandomizationMode = "within_band"
    exploration_percent: int = 10
    new_limit: int | None = None
    review_limit: int | None = None
    # Resolved from the deck's preset for a single-deck session; ``None`` keeps
    # the legacy category/importance ordering for every other scope.
    display_order: DisplayOrder | None = None

    def __post_init__(self) -> None:
        if self.category_order not in ("learning_review_new", "learning_merged"):
            raise InvalidSessionSettings("invalid category order")
        if self.within_category_order not in ("importance_first", "due_first"):
            raise InvalidSessionSettings("invalid within-category order")
        if self.randomization_mode not in ("off", "within_band", "exploration"):
            raise InvalidSessionSettings("invalid randomization mode")
        if not 0 <= self.exploration_percent <= 100:
            raise InvalidSessionSettings("exploration percent must be between 0 and 100")
        if self.new_limit is not None and self.new_limit < 0:
            raise InvalidSessionSettings("new limit must be non-negative")
        if self.review_limit is not None and self.review_limit < 0:
            raise InvalidSessionSettings("review limit must be non-negative")

    def to_json(self, seed: int) -> dict[str, Any]:
        return {
            "schema_version": SETTINGS_SCHEMA_VERSION,
            "category_order": self.category_order,
            "within_category_order": self.within_category_order,
            "randomization_mode": self.randomization_mode,
            "exploration_percent": self.exploration_percent,
            "new_limit": self.new_limit,
            "review_limit": self.review_limit,
            "display_order": (
                self.display_order.to_json()
                if self.display_order is not None
                else None
            ),
            "seed": seed,
        }

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> SessionSettings:
        within_category_order = data.get(
            "within_category_order",
            "importance_first",
        )
        # Stored sessions from before the importance rename keep ordering;
        # ``to_json`` always writes the new key.
        if within_category_order == "priority_first":
            within_category_order = "importance_first"
        display_order = data.get("display_order")
        return cls(
            category_order=data.get("category_order", "learning_review_new"),
            within_category_order=within_category_order,
            randomization_mode=data.get("randomization_mode", "within_band"),
            exploration_percent=int(data.get("exploration_percent", 10)),
            new_limit=(
                int(data["new_limit"]) if data.get("new_limit") is not None else None
            ),
            review_limit=(
                int(data["review_limit"]) if data.get("review_limit") is not None else None
            ),
            display_order=(
                DisplayOrder.from_json(display_order)
                if isinstance(display_order, Mapping)
                else None
            ),
        )


@dataclass(frozen=True, slots=True)
class ReviewSession:
    id: UUID
    user_id: UserId
    mode: SessionMode
    allow_ahead: bool
    scope_schema_version: int
    scope_json: dict[str, Any]
    settings_schema_version: int
    settings_json: dict[str, Any]
    seed: int
    target_count: int | None
    coverage_json: dict[str, Any]
    queue_as_of: datetime
    status: SessionStatus
    ended_reason: str | None
    created_at: datetime
    updated_at: datetime
    ended_at: datetime | None = None
    # Soft-deleted sessions stay in storage (and keep tagging their review logs
    # for allowances and statistics) but disappear from every normal read.
    deleted_at: datetime | None = None

    @property
    def scope(self) -> SessionScope:
        return SessionScope.from_json(self.scope_json)

    @property
    def settings(self) -> SessionSettings:
        return SessionSettings.from_json(self.settings_json)

    @property
    def limit_pool_policy(self) -> LimitPoolPolicy | None:
        """The limits-start-from-top policy this session was planned with."""
        data = self.settings_json.get("limit_pool_policy")
        if not isinstance(data, Mapping):
            return None
        return LimitPoolPolicy.from_json(data)


@dataclass(frozen=True, slots=True)
class SessionItem:
    id: UUID
    user_id: UserId
    session_id: UUID
    card_id: CardId
    source_kind: ItemKind
    status: ItemStatus
    log_id: ReviewLogId | None
    ordinal: int
    original_due: datetime
    study_day: StudyDay
    created_at: datetime
    updated_at: datetime
    reviewed_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class SessionCounts:
    planned: int
    reviewed: int
    skipped: int

    @property
    def remaining(self) -> int:
        return self.planned


@dataclass(frozen=True, slots=True)
class QueueCandidate:
    card: Card
    category: Literal["learning", "review", "new"]
    importance_tier: int = DEFAULT_TIER
    # The resolved label value in tenths (1-99). ``weight`` is the ordering
    # value after branch composition; ``None`` means "use this value".
    importance_value: int | None = None
    weight: float | None = None
    source_kind: ItemKind = "normal"
    # A learning card whose current step was scheduled on an earlier study
    # day. Display order treats it separately from same-day learning steps.
    interday: bool = False
    # Current FSRS retrievability; only populated when the preset's review
    # sort order needs it.
    retrievability: float | None = None
    meta: QueueMeta | None = None


@dataclass(frozen=True, slots=True)
class SessionQueueItem:
    item: SessionItem
    card: Card
    content: CardContent
    importance_tier: int = DEFAULT_TIER
    importance_value: int = 20


@dataclass(frozen=True, slots=True)
class SessionState:
    session: ReviewSession
    items: tuple[SessionQueueItem, ...]
    counts: SessionCounts
    # Cards deferred by a same-day skip; still planned, but not next yet.
    skipped_card_ids: frozenset[CardId] = field(default_factory=frozenset)

    @property
    def next_item(self) -> SessionQueueItem | None:
        for item in self.items:
            if (
                item.item.status == "planned"
                and item.item.card_id not in self.skipped_card_ids
            ):
                return item
        return None


@dataclass(frozen=True, slots=True)
class ReviewStreamItem:
    card: Card
    content: CardContent
    importance_tier: int
    importance_value: int
    category: Literal["learning", "review", "new"]


@dataclass(frozen=True, slots=True)
class ReviewStreamCounts:
    learning: int
    review: int
    new: int
    total: int


@dataclass(frozen=True, slots=True)
class ReviewStream:
    items: tuple[ReviewStreamItem, ...]
    counts: ReviewStreamCounts
    as_of: datetime
    study_day: StudyDay


@dataclass(frozen=True, slots=True)
class StartSessionCommand:
    """A composable set: scope × weights × ahead × target.

    ``filtered`` selects every matching card instead of only due cards; the
    resulting items are tagged ``filtered`` and bypass the daily allowance.
    ``weights`` (or ``weight_profile_id``) turns the set into a weighted
    allocation, and ``target_count`` bounds any set.
    """

    scope: SessionScope = field(default_factory=SessionScope)
    settings: SessionSettings = field(default_factory=SessionSettings)
    seed: int | None = None
    filtered: bool = False
    target_count: int | None = None
    weight_profile_id: UUID | None = None
    weights: Mapping[UUID, int] | None = None
    allow_ahead: bool = False
    start_ahead: bool = False
    ahead_horizon_days: int = 1
    ahead_target_count: int | None = None
