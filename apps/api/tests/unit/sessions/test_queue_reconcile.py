"""Optimizer queue reconciliation: reuse, delete, protect, renumber."""

from __future__ import annotations

from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.sessions.models import SessionItem
from fsrs_cards_api.modules.sessions.queue_reconcile import (
    reconcile_optimizer_queue,
)

NOW = datetime(2026, 11, 25, 9, 0, tzinfo=UTC)
USER = UserId(UUID(int=1))
SESSION = UUID(int=900)


def _card(index: int) -> CardId:
    return CardId(UUID(int=100 + index))


def _item(
    card_id: CardId,
    ordinal: int,
    *,
    status: str = "planned",
) -> SessionItem:
    return SessionItem(
        id=uuid4(),
        user_id=USER,
        session_id=SESSION,
        card_id=card_id,
        source_kind="optimizer",
        status=status,  # type: ignore[arg-type]
        log_id=None,
        ordinal=ordinal,
        original_due=NOW,
        study_day=StudyDay(date(2026, 11, 25)),
        created_at=NOW,
        updated_at=NOW,
        reviewed_at=None,
    )


def test_reuses_planned_rows_and_deletes_dropped_cards() -> None:
    a, b, c = _item(_card(1), 0), _item(_card(2), 1), _item(_card(3), 2)

    plan = reconcile_optimizer_queue(
        [a, b, c],
        [_card(2), _card(3)],
    )

    assert plan.planned_card_ids == (_card(2), _card(3))
    assert plan.delete_item_ids == (a.id,)
    reused = {item_id: ordinal for item_id, ordinal in plan.ordinals}
    assert reused[b.id] == 0
    assert reused[c.id] == 1
    assert plan.new_items == ()


def test_adds_new_cards_after_existing_planned_rows() -> None:
    a = _item(_card(1), 0)

    plan = reconcile_optimizer_queue([a], [_card(1), _card(2)])

    assert plan.planned_card_ids == (_card(1), _card(2))
    assert plan.delete_item_ids == ()
    assert [(item.card_id, item.ordinal) for item in plan.new_items] == [
        (_card(2), 1)
    ]


def test_reviewed_rows_are_preserved_and_never_readded() -> None:
    reviewed = _item(_card(1), 0, status="reviewed")
    planned = _item(_card(2), 1)

    plan = reconcile_optimizer_queue(
        [reviewed, planned],
        [_card(1), _card(2)],
    )

    assert plan.planned_card_ids == (_card(2),)
    assert plan.delete_item_ids == ()
    assert dict(plan.ordinals)[reviewed.id] == 0


def test_skipped_rows_are_never_resurrected() -> None:
    skipped = _item(_card(1), 0, status="skipped")

    plan = reconcile_optimizer_queue([skipped], [_card(1), _card(2)])

    assert plan.planned_card_ids == (_card(2),)
    assert [item.card_id for item in plan.new_items] == [_card(2)]
    assert dict(plan.ordinals)[skipped.id] == 0


def test_protected_planned_card_survives_a_plan_that_drops_it() -> None:
    a = _item(_card(1), 0)
    b = _item(_card(2), 1)

    plan = reconcile_optimizer_queue(
        [a, b],
        [],
        protect_item_ids={a.id},
    )

    assert plan.planned_card_ids == (_card(1),)
    assert plan.delete_item_ids == (b.id,)
    assert dict(plan.ordinals)[a.id] == 0


def test_duplicate_and_blocked_desired_ids_collapse() -> None:
    reviewed = _item(_card(1), 0, status="reviewed")

    plan = reconcile_optimizer_queue(
        [reviewed],
        [_card(2), _card(2), _card(1), _card(3)],
    )

    assert plan.planned_card_ids == (_card(2), _card(3))


def test_history_keeps_its_relative_order_before_the_new_queue() -> None:
    reviewed = _item(_card(1), 0, status="reviewed")
    skipped = _item(_card(2), 1, status="skipped")
    planned = _item(_card(3), 2)

    plan = reconcile_optimizer_queue(
        [planned, skipped, reviewed],
        [_card(3)],
    )

    assert dict(plan.ordinals)[reviewed.id] == 0
    assert dict(plan.ordinals)[skipped.id] == 1
    assert dict(plan.ordinals)[planned.id] == 2


def test_max_planned_trims_the_tail_but_not_protected_rows() -> None:
    a = _item(_card(1), 0)

    plan = reconcile_optimizer_queue(
        [a],
        [_card(1), _card(2), _card(3)],
        max_planned=2,
    )
    assert plan.planned_card_ids == (_card(1), _card(2))

    protected = reconcile_optimizer_queue(
        [a],
        [_card(2)],
        protect_item_ids={a.id},
        max_planned=0,
    )
    assert protected.planned_card_ids == (_card(1),)


def test_output_is_deterministic_for_shuffled_input() -> None:
    items = [_item(_card(1), 0), _item(_card(2), 1), _item(_card(3), 2)]

    first = reconcile_optimizer_queue(items, [_card(3), _card(1), _card(4)])
    second = reconcile_optimizer_queue(
        list(reversed(items)),
        [_card(3), _card(1), _card(4)],
    )

    assert first.planned_card_ids == second.planned_card_ids
    assert first.delete_item_ids == second.delete_item_ids
    assert first.new_items == second.new_items
