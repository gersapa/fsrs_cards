"""Membership reconciliation for bounded session sets (ADR 0045).

A session item is a view over the card's current state, not a lock. On open and
on resume, every planned item is checked against that state and resolved when
the membership can no longer be honoured:

* a missing or soft-deleted card, a suspended card, or a buried card;
* an ``ahead`` or ``filtered`` member whose card was reviewed after the set was
  snapshotted (``last_review > queue_as_of``);
* any other member whose card is no longer due: REVIEW cards stay due for
  their whole study day, while LEARNING and RELEARNING remain instant-based.

A card that is due again — including a same-day learning repetition — stays
pending. The rules are pure so the boundaries can be tested without a store.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from .models import SessionItem

ResolutionReason = Literal[
    "missing",
    "suspended",
    "buried",
    "reviewed_elsewhere",
    "not_due",
]

# Members selected for their current due instant must still be due when the set
# is opened. Filtered members were selected without a due test, and ahead
# members were deliberately selected before their due date.
_DUE_DRIVEN_KINDS = frozenset({"normal", "weighted"})


@dataclass(frozen=True, slots=True)
class Resolution:
    item_id: UUID
    card_id: CardId
    reason: ResolutionReason


def resolve_pending_items(
    items: Sequence[SessionItem],
    cards: Mapping[CardId, Card],
    *,
    now: datetime,
    review_due_before: datetime,
    queue_as_of: datetime,
    active_card_ids: Collection[UUID],
    suspended_card_ids: Collection[UUID],
    buried_card_ids: Collection[UUID],
) -> tuple[Resolution, ...]:
    """Return the planned items that no longer belong in the set."""
    active = set(active_card_ids)
    suspended = set(suspended_card_ids)
    buried = set(buried_card_ids)
    resolved: list[Resolution] = []
    for item in items:
        if item.status != "planned":
            continue
        card = cards.get(item.card_id)
        if card is None or item.card_id not in active:
            resolved.append(Resolution(item.id, item.card_id, "missing"))
            continue
        if item.card_id in suspended:
            resolved.append(Resolution(item.id, item.card_id, "suspended"))
            continue
        if item.card_id in buried:
            resolved.append(Resolution(item.id, item.card_id, "buried"))
            continue
        if item.source_kind in _DUE_DRIVEN_KINDS:
            deadline = (
                review_due_before
                if card.state is State.REVIEW
                else now
            )
            if card.due > deadline:
                resolved.append(Resolution(item.id, item.card_id, "not_due"))
            continue
        if card.last_review is not None and card.last_review > queue_as_of:
            resolved.append(
                Resolution(item.id, item.card_id, "reviewed_elsewhere")
            )
    return tuple(resolved)
