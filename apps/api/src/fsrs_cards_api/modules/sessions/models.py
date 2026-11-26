"""Session domain models and serialized scope/settings payloads."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.importance import DEFAULT_TIER
from fsrs_cards_api.modules.content.models import CardContent, CardFilter
from fsrs_cards_api.modules.content.rsd import RsdCondition

from .errors import InvalidSessionSettings

SessionMode = Literal["normal", "weighted", "filtered", "optimizer"]
SessionStatus = Literal["active", "paused", "ended", "abandoned"]
ItemKind = Literal["normal", "weighted", "ahead", "filtered", "optimizer"]
ItemStatus = Literal["planned", "reviewed", "skipped"]

SCOPE_SCHEMA_VERSION = 1
SETTINGS_SCHEMA_VERSION = 2

CategoryOrder = Literal["learning_review_new", "learning_merged"]
WithinCategoryOrder = Literal["importance_first", "due_first"]
RandomizationMode = Literal["off", "within_band", "exploration"]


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


@dataclass(frozen=True, slots=True)
class OptimizerBudget:
    """The plan snapshot an optimizer session enforces at submission time."""

    plan_id: UUID
    study_day: StudyDay
    plan_created_at: datetime
    attempt_cap: int


def optimizer_budget(session: ReviewSession) -> OptimizerBudget | None:
    if session.mode != "optimizer":
        return None
    raw = session.settings_json.get("optimizer")
    if not isinstance(raw, dict):
        raise InvalidSessionSettings("optimizer session metadata is missing")
    cap = raw.get("attempt_cap")
    if cap is None:
        return None
    try:
        return OptimizerBudget(
            plan_id=UUID(str(raw["plan_id"])),
            study_day=StudyDay.from_date(date.fromisoformat(str(raw["study_day"]))),
            plan_created_at=datetime.fromisoformat(str(raw["plan_created_at"])),
            attempt_cap=int(cap),
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidSessionSettings("optimizer session metadata is invalid") from exc


@dataclass(frozen=True, slots=True)
class OptimizerQueueMetadata:
    """The plan currently shaping the session queue (ADR 0195).

    The budget anchor above is immutable; this metadata moves on every live
    replan. ``revision`` is the optimistic concurrency token used by the
    workbench, and ``attempts_base`` is the cumulative attempt count when the
    queue plan was adopted.
    """

    plan_id: UUID
    created_at: datetime
    revision: int
    attempts_base: int
    snapshot_fingerprint: str | None


def optimizer_queue_metadata(
    session: ReviewSession,
) -> OptimizerQueueMetadata | None:
    if session.mode != "optimizer":
        return None
    raw = session.settings_json.get("optimizer")
    if not isinstance(raw, dict):
        raise InvalidSessionSettings("optimizer session metadata is missing")
    try:
        plan_id = UUID(str(raw.get("queue_plan_id") or raw["plan_id"]))
        created_at = datetime.fromisoformat(
            str(raw.get("queue_plan_created_at") or raw["plan_created_at"])
        )
        revision_raw = raw.get("queue_revision", 0)
        revision = 0 if revision_raw is None else int(revision_raw)
        base_raw = raw.get("queue_plan_attempts_base")
        if base_raw is None:
            base_raw = raw.get("attempts_used", 0)
        attempts_base = 0 if base_raw is None else int(base_raw)
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidSessionSettings("optimizer queue metadata is invalid") from exc
    fingerprint = raw.get("queue_snapshot_fingerprint")
    return OptimizerQueueMetadata(
        plan_id=plan_id,
        created_at=created_at,
        revision=revision,
        attempts_base=attempts_base,
        snapshot_fingerprint=None if fingerprint is None else str(fingerprint),
    )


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

    @property
    def next_item(self) -> SessionQueueItem | None:
        for item in self.items:
            if item.item.status == "planned":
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
    optimizer: bool = False
    optimizer_plan_id: UUID | None = None
    target_count: int | None = None
    weight_profile_id: UUID | None = None
    weights: Mapping[UUID, int] | None = None
    allow_ahead: bool = False
    start_ahead: bool = False
    ahead_horizon_days: int = 1
    ahead_target_count: int | None = None
