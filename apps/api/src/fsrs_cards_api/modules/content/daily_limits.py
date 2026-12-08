"""Per-deck daily-limit resolution.

A deck's effective new/review allowances resolve per field, in this order:

1. today-only override for the stored study day,
2. persistent deck override,
3. the deck's preset limit.

The resolver intentionally does not walk deck ancestors for a deck's own limit: a
deck's limit applies to cards directly in that deck, and subdecks use their own limits.
Anki's "Limits start from top" adds subtree *pools* on top of those per-deck limits:

- the selected deck's limit caps the total gathered from its subtree when subdecks are
  included, and
- when the switch is on, every higher-level deck's limit also caps that total.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID

from fsrs_core.kernel.study_day import StudyDay

if TYPE_CHECKING:
    from fsrs_core.domain.preset import SchedulingPreset

    from .models import Deck

LimitSource = Literal["today", "deck", "preset"]


@dataclass(frozen=True, slots=True)
class DeckTodayLimits:
    """One stored today-only row for a deck and study day."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int | None
    reviews_per_day: int | None
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DeckDailyLimits:
    """Effective limits and the raw values they resolve from."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int
    reviews_per_day: int
    new_source: LimitSource
    reviews_source: LimitSource
    today_new_per_day: int | None
    today_reviews_per_day: int | None
    deck_new_per_day: int | None
    deck_reviews_per_day: int | None
    preset_new_per_day: int
    preset_reviews_per_day: int


@dataclass(frozen=True, slots=True)
class DailyLimitPool:
    """One subtree-wide total cap (Anki's limits-start-from-top rule)."""

    deck_id: UUID
    deck_ids: tuple[UUID, ...]
    new_per_day: int
    reviews_per_day: int


@dataclass(frozen=True, slots=True)
class DailyLimitClaim:
    """The deck scope a single review submission claims against."""

    deck_id: UUID
    study_day: StudyDay
    new_per_day: int
    reviews_per_day: int
    pools: tuple[DailyLimitPool, ...] = ()


@dataclass(frozen=True, slots=True)
class LimitPoolPolicy:
    """The session-scoped decision about which subtree totals apply.

    ``from_top`` mirrors the selected deck's preset switch; ``include_subdecks``
    mirrors the study scope. Stored on a session so grading uses the policy the
    plan used.
    """

    selected_deck_id: UUID
    include_subdecks: bool
    from_top: bool

    def to_json(self) -> dict[str, Any]:
        return {
            "selected_deck_id": str(self.selected_deck_id),
            "include_subdecks": self.include_subdecks,
            "from_top": self.from_top,
        }

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> LimitPoolPolicy | None:
        selected = data.get("selected_deck_id")
        if not selected:
            return None
        return cls(
            selected_deck_id=UUID(str(selected)),
            include_subdecks=bool(data.get("include_subdecks", True)),
            from_top=bool(data.get("from_top", False)),
        )


def descendant_deck_ids(
    decks: Sequence[Deck],
    roots: Sequence[UUID],
    *,
    include_subdecks: bool = True,
) -> set[UUID]:
    """The selected decks and, when included, every deck below them."""
    known = {deck.id for deck in decks}
    selected = [deck_id for deck_id in roots if deck_id in known]
    if not include_subdecks:
        return set(selected)
    children: dict[UUID | None, list[UUID]] = {}
    for deck in decks:
        children.setdefault(deck.parent_id, []).append(deck.id)
    resolved: set[UUID] = set()
    stack = list(selected)
    while stack:
        current = stack.pop()
        if current in resolved:
            continue
        resolved.add(current)
        stack.extend(children.get(current, []))
    return resolved


def ancestor_deck_ids(decks: Sequence[Deck], deck_id: UUID) -> tuple[UUID, ...]:
    """The deck and its ancestors, nearest first; stops at a missing parent."""
    by_id = {deck.id: deck for deck in decks}
    chain: list[UUID] = []
    current: UUID | None = deck_id
    while current is not None and current in by_id:
        chain.append(current)
        current = by_id[current].parent_id
    return tuple(chain)


def resolve_limit_pools(
    decks: Sequence[Deck],
    limits: Mapping[UUID, DeckDailyLimits],
    policy: LimitPoolPolicy,
) -> tuple[DailyLimitPool, ...]:
    """The subtree total caps for a single-deck scope (Anki's rule)."""
    known = {deck.id for deck in decks}
    selected = policy.selected_deck_id
    if selected not in known:
        return ()
    cap_ids: list[UUID] = []
    if policy.include_subdecks:
        subtree = descendant_deck_ids(decks, (selected,))
        if len(subtree) > 1:
            cap_ids.append(selected)
    if policy.from_top:
        for ancestor_id in ancestor_deck_ids(decks, selected)[1:]:
            if ancestor_id not in cap_ids:
                cap_ids.append(ancestor_id)
    pools: list[DailyLimitPool] = []
    for cap_id in cap_ids:
        limit = limits.get(cap_id)
        if limit is None:
            continue
        pools.append(
            DailyLimitPool(
                deck_id=cap_id,
                deck_ids=tuple(
                    sorted(
                        descendant_deck_ids(decks, (cap_id,)),
                        key=str,
                    )
                ),
                new_per_day=limit.new_per_day,
                reviews_per_day=limit.reviews_per_day,
            )
        )
    return tuple(pools)


def apply_new_review_clamp(
    new_remaining: int,
    review_remaining: int,
    *,
    new_cards_ignore_review_limit: bool,
) -> int:
    """DO-3's coupling, applied to remaining slots (never to raw limits)."""
    if new_cards_ignore_review_limit:
        return new_remaining
    return min(new_remaining, review_remaining)


def resolve_limit(
    today: int | None,
    deck: int | None,
    preset: int,
) -> tuple[int, LimitSource]:
    """Resolve one new/review field with the documented precedence."""

    if today is not None:
        return today, "today"
    if deck is not None:
        return deck, "deck"
    return preset, "preset"


def resolve_deck_daily_limits(
    *,
    deck_id: UUID,
    study_day: StudyDay,
    preset_new_per_day: int,
    preset_reviews_per_day: int,
    deck_new_per_day: int | None,
    deck_reviews_per_day: int | None,
    today_new_per_day: int | None,
    today_reviews_per_day: int | None,
) -> DeckDailyLimits:
    new_limit, new_source = resolve_limit(
        today_new_per_day,
        deck_new_per_day,
        preset_new_per_day,
    )
    review_limit, review_source = resolve_limit(
        today_reviews_per_day,
        deck_reviews_per_day,
        preset_reviews_per_day,
    )
    return DeckDailyLimits(
        deck_id=deck_id,
        study_day=study_day,
        new_per_day=new_limit,
        reviews_per_day=review_limit,
        new_source=new_source,
        reviews_source=review_source,
        today_new_per_day=today_new_per_day,
        today_reviews_per_day=today_reviews_per_day,
        deck_new_per_day=deck_new_per_day,
        deck_reviews_per_day=deck_reviews_per_day,
        preset_new_per_day=preset_new_per_day,
        preset_reviews_per_day=preset_reviews_per_day,
    )


def resolve_deck_limits(
    decks: Sequence[Deck],
    presets: Mapping[UUID, SchedulingPreset],
    today: Mapping[UUID, DeckTodayLimits],
    study_day: StudyDay,
) -> dict[UUID, DeckDailyLimits]:
    """Resolve the effective limits for every deck from already-loaded rows."""
    resolved: dict[UUID, DeckDailyLimits] = {}
    for deck in decks:
        preset = presets.get(deck.preset_id)
        if preset is None:
            continue
        today_row = today.get(deck.id)
        resolved[deck.id] = resolve_deck_daily_limits(
            deck_id=deck.id,
            study_day=study_day,
            preset_new_per_day=preset.limits.new_per_day,
            preset_reviews_per_day=preset.limits.reviews_per_day,
            deck_new_per_day=deck.new_per_day,
            deck_reviews_per_day=deck.reviews_per_day,
            today_new_per_day=(
                today_row.new_per_day if today_row is not None else None
            ),
            today_reviews_per_day=(
                today_row.reviews_per_day if today_row is not None else None
            ),
        )
    return resolved
