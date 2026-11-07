"""Weighted-review weight resolution and deck allocation (ADR 0015).

The allocator works over any eligible-member counts: a due-driven set passes
due REVIEW cards, and a filtered + weighted set passes every REVIEW card in
the filtered universe (ADR 0045). New cards are excluded; learning cards are
handled outside this module.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from uuid import UUID

from .errors import InvalidScope


@dataclass(frozen=True, slots=True)
class DeckInfo:
    deck_id: UUID
    parent_id: UUID | None


@dataclass(frozen=True, slots=True)
class WeightedBucket:
    deck_id: UUID
    weight_tenths: int
    due_counts: Mapping[UUID, int]

    @property
    def due_total(self) -> int:
        return sum(self.due_counts.values())


@dataclass(frozen=True, slots=True)
class BucketAllocation:
    deck_id: UUID
    weight_tenths: int
    eligible: int
    allocated: int
    shortfall: int
    by_preset: Mapping[UUID, int]


@dataclass(frozen=True, slots=True)
class WeightedAllocation:
    requested_target: int
    effective_target: int
    allocated: int
    unallocated: int
    buckets: tuple[BucketAllocation, ...]
    preset_remaining: Mapping[UUID, int]


def resolve_deck_weights(
    selected_deck_ids: Sequence[UUID],
    decks: Mapping[UUID, DeckInfo],
    explicit_weights: Mapping[UUID, int],
) -> dict[UUID, int]:
    """Resolve each selected deck to its nearest explicit weight."""
    if not selected_deck_ids:
        raise InvalidScope("weighted review requires at least one selected deck")
    resolved: dict[UUID, int] = {}
    for deck_id in selected_deck_ids:
        current: UUID | None = deck_id
        seen: set[UUID] = set()
        found: int | None = None
        while current is not None and current not in seen:
            seen.add(current)
            if current in explicit_weights:
                found = explicit_weights[current]
                break
            info = decks.get(current)
            current = info.parent_id if info is not None else None
        if found is None:
            raise InvalidScope(
                f"deck {deck_id} has no explicit weight and no weighted ancestor"
            )
        if not 0 <= found <= 1000:
            raise InvalidScope("deck weights must be integer tenths 0..1000")
        resolved[deck_id] = found
    if all(weight == 0 for weight in resolved.values()):
        raise InvalidScope("at least one selected deck must have a positive weight")
    return resolved


def _apportion(
    target: int,
    buckets: Sequence[WeightedBucket],
) -> dict[UUID, int]:
    total_weight = sum(bucket.weight_tenths for bucket in buckets)
    if target <= 0 or total_weight <= 0:
        return {bucket.deck_id: 0 for bucket in buckets}
    quotas = {
        bucket.deck_id: target * bucket.weight_tenths / total_weight
        for bucket in buckets
    }
    floors = {
        bucket.deck_id: min(int(quotas[bucket.deck_id]), bucket.due_total)
        for bucket in buckets
    }
    remaining = target - sum(floors.values())
    order = sorted(
        buckets,
        key=lambda bucket: (
            -(quotas[bucket.deck_id] - int(quotas[bucket.deck_id])),
            str(bucket.deck_id),
        ),
    )
    while remaining > 0:
        progressed = False
        for bucket in order:
            if remaining == 0:
                break
            if floors[bucket.deck_id] < bucket.due_total:
                floors[bucket.deck_id] += 1
                remaining -= 1
                progressed = True
        if not progressed:
            break
    return floors


def allocate_weighted(
    target: int,
    buckets: Sequence[WeightedBucket],
    preset_allowances: Mapping[UUID, int],
) -> WeightedAllocation:
    """Allocate a target across positively weighted buckets."""
    if target < 0:
        raise InvalidScope("weighted target must be non-negative")
    positive = [bucket for bucket in buckets if bucket.weight_tenths > 0]
    if not positive:
        raise InvalidScope("at least one deck must have a positive weight")

    due_by_preset: dict[UUID, int] = {}
    for bucket in positive:
        for preset_id, count in bucket.due_counts.items():
            due_by_preset[preset_id] = due_by_preset.get(preset_id, 0) + count
    total_due = sum(bucket.due_total for bucket in positive)
    feasible = sum(
        min(max(0, preset_allowances.get(preset_id, 0)), due)
        for preset_id, due in due_by_preset.items()
    )
    effective = min(target, total_due, feasible)

    quotas = _apportion(effective, positive)
    budgets = {
        preset_id: max(0, allowance)
        for preset_id, allowance in preset_allowances.items()
    }
    selected: dict[UUID, int] = {bucket.deck_id: 0 for bucket in positive}
    by_preset: dict[UUID, dict[UUID, int]] = {
        bucket.deck_id: {} for bucket in positive
    }

    # Fill each bucket's quota using its presets under the global preset budgets.
    for bucket in sorted(positive, key=lambda item: str(item.deck_id)):
        need = quotas[bucket.deck_id]
        for preset_id in sorted(bucket.due_counts, key=str):
            if need <= 0:
                break
            take = min(
                bucket.due_counts[preset_id],
                budgets.get(preset_id, 0),
                need,
            )
            if take <= 0:
                continue
            budgets[preset_id] = budgets.get(preset_id, 0) - take
            selected[bucket.deck_id] += take
            by_preset[bucket.deck_id][preset_id] = take
            need -= take

    # Redistribute any surplus after caps to decks that still have eligible cards
    # and remaining preset allowance. One slot per pass keeps it deterministic.
    redistribution_order = sorted(
        positive,
        key=lambda bucket: (-bucket.weight_tenths, str(bucket.deck_id)),
    )
    while True:
        surplus = effective - sum(selected.values())
        if surplus <= 0:
            break
        progressed = False
        for bucket in redistribution_order:
            if surplus <= 0:
                break
            filled = selected[bucket.deck_id]
            if filled >= bucket.due_total:
                continue
            for preset_id in sorted(bucket.due_counts, key=str):
                already = by_preset[bucket.deck_id].get(preset_id, 0)
                if already >= bucket.due_counts[preset_id]:
                    continue
                if budgets.get(preset_id, 0) <= 0:
                    continue
                by_preset[bucket.deck_id][preset_id] = already + 1
                selected[bucket.deck_id] += 1
                budgets[preset_id] -= 1
                surplus -= 1
                progressed = True
                break
        if not progressed:
            break

    total_weight = sum(bucket.weight_tenths for bucket in positive)
    allocations = tuple(
        BucketAllocation(
            deck_id=bucket.deck_id,
            weight_tenths=bucket.weight_tenths,
            eligible=bucket.due_total,
            allocated=selected[bucket.deck_id],
            # The share the bucket's weight earned from the effective target
            # (floored) that redistribution did not fill: an empty or capped
            # branch reports the slots it could not take.
            shortfall=max(
                0,
                int(effective * bucket.weight_tenths / total_weight)
                - selected[bucket.deck_id],
            ),
            by_preset=dict(by_preset[bucket.deck_id]),
        )
        for bucket in positive
    )
    allocated = sum(selected.values())
    return WeightedAllocation(
        requested_target=target,
        effective_target=effective,
        allocated=allocated,
        unallocated=target - allocated,
        buckets=allocations,
        preset_remaining=budgets,
    )
