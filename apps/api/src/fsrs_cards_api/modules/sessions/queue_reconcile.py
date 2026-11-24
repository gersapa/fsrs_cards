"""Pure reconciliation of an optimizer session queue against a fresh plan.

The session keeps the budget window it started with; only the pending queue is
replaced. Rows with a reviewed or skipped status are session history and are
never touched. Planned rows are reused when the new plan keeps their card and
deleted when it drops them, because the ``(session_id, card_id)`` unique index
forbids re-adding a card later.

Ordinals are global across every status, so the caller renumbers all rows in
two phases; this helper only decides the final assignment.
"""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import CardId

from .models import SessionItem


@dataclass(frozen=True, slots=True)
class NewQueueItem:
    """A card the new plan adds; the caller builds the session item."""

    card_id: CardId
    ordinal: int


@dataclass(frozen=True, slots=True)
class QueueReconcilePlan:
    """Final ordinals, inserts, and deletions for one queue replacement."""

    ordinals: tuple[tuple[UUID, int], ...]
    new_items: tuple[NewQueueItem, ...]
    delete_item_ids: tuple[UUID, ...]
    planned_card_ids: tuple[CardId, ...]


def reconcile_optimizer_queue(
    existing_items: Sequence[SessionItem],
    desired_card_ids: Sequence[CardId],
    *,
    protect_item_ids: Collection[UUID] = frozenset(),
    max_planned: int | None = None,
) -> QueueReconcilePlan:
    """Return how to replace the planned queue with ``desired_card_ids``.

    ``desired_card_ids`` is the new plan order after eligibility and budget
    filtering. Reviewed and skipped cards are blocked from re-entering the
    session. ``protect_item_ids`` names planned rows that must stay planned even
    when the new plan omits them, so a card already on screen is never dropped.
    ``max_planned`` caps the final planned count; protected rows are exempt.
    """
    if max_planned is not None and max_planned < 0:
        raise ValueError("max_planned must not be negative")

    ordered = sorted(existing_items, key=lambda item: (item.ordinal, str(item.id)))
    history = [item for item in ordered if item.status != "planned"]
    planned = [item for item in ordered if item.status == "planned"]

    blocked = {item.card_id for item in history}
    planned_by_card = {item.card_id: item for item in planned}

    selected: list[CardId] = []
    seen: set[CardId] = set()
    for item in planned:
        if item.id in protect_item_ids and item.card_id not in blocked:
            selected.append(item.card_id)
            seen.add(item.card_id)

    for card_id in desired_card_ids:
        if card_id in seen or card_id in blocked:
            continue
        if max_planned is not None and len(selected) >= max_planned:
            break
        selected.append(card_id)
        seen.add(card_id)

    selected_set = set(selected)
    delete_item_ids = tuple(
        item.id for item in planned if item.card_id not in selected_set
    )

    ordinals: list[tuple[UUID, int]] = []
    for ordinal, item in enumerate(history):
        ordinals.append((item.id, ordinal))
    base = len(history)
    new_items: list[NewQueueItem] = []
    for offset, card_id in enumerate(selected):
        ordinal = base + offset
        existing = planned_by_card.get(card_id)
        if existing is None:
            new_items.append(NewQueueItem(card_id=card_id, ordinal=ordinal))
        else:
            ordinals.append((existing.id, ordinal))

    assigned = [ordinal for _, ordinal in ordinals] + [
        item.ordinal for item in new_items
    ]
    assert len(assigned) == len(set(assigned))
    assert sorted(assigned) == list(range(len(assigned)))
    assert not (blocked & selected_set)
    assert len(selected) == len(set(selected))

    return QueueReconcilePlan(
        ordinals=tuple(ordinals),
        new_items=tuple(new_items),
        delete_item_ids=delete_item_ids,
        planned_card_ids=tuple(selected),
    )
