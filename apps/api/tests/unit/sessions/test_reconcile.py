"""Membership reconciliation rules and their boundaries (ADR 0045)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.sessions.models import SessionItem
from fsrs_cards_api.modules.sessions.reconcile import resolve_pending_items

NOW = datetime(2026, 11, 3, 9, 0, tzinfo=UTC)
REVIEW_DUE_BEFORE = datetime(2026, 11, 4, tzinfo=UTC) - timedelta(
    microseconds=1
)
QUEUE_AS_OF = NOW - timedelta(hours=1)
USER = UserId(UUID(int=1))
PRESET = PresetId(UUID(int=2))


def _card(
    index: int,
    *,
    state: State = State.REVIEW,
    due: datetime,
    last_review: datetime | None = None,
) -> Card:
    card_id = CardId(UUID(int=100 + index))
    if state is State.NEW:
        return Card.new(USER, PRESET, due, card_id=card_id)
    return Card(
        id=card_id,
        user_id=USER,
        preset_id=PRESET,
        state=state,
        step=0 if state in (State.LEARNING, State.RELEARNING) else None,
        stability=10.0,
        difficulty=5.0,
        due=due,
        last_review=last_review or due - timedelta(days=10),
        created_at=due - timedelta(days=20),
        updated_at=due - timedelta(days=10),
        reps=5,
    )


def _item(
    card: Card,
    *,
    source_kind: str = "normal",
    status: str = "planned",
) -> SessionItem:
    return SessionItem(
        id=uuid4(),
        user_id=USER,
        session_id=UUID(int=900),
        card_id=card.id,
        source_kind=source_kind,  # type: ignore[arg-type]
        status=status,  # type: ignore[arg-type]
        log_id=None,
        ordinal=0,
        original_due=card.due,
        study_day=StudyDay(date(2026, 11, 3)),
        created_at=QUEUE_AS_OF,
        updated_at=QUEUE_AS_OF,
        reviewed_at=None,
    )


def _resolve(
    items,
    cards,
    *,
    active=None,
    suspended=(),
    buried=(),
):
    cards_by_id = {card.id: card for card in cards}
    active_ids = (
        {card.id for card in cards} if active is None else set(active)
    )
    return resolve_pending_items(
        items,
        cards_by_id,
        now=NOW,
        review_due_before=REVIEW_DUE_BEFORE,
        queue_as_of=QUEUE_AS_OF,
        active_card_ids=active_ids,
        suspended_card_ids=suspended,
        buried_card_ids=buried,
    )


def test_due_driven_member_stays_while_due_and_drops_when_no_longer_due() -> None:
    due_now = _card(1, due=NOW - timedelta(minutes=1))
    due_later_today = _card(2, due=NOW + timedelta(hours=1))
    not_due = _card(3, due=NOW + timedelta(days=1))
    items = [_item(due_now), _item(due_later_today), _item(not_due)]

    resolutions = _resolve(items, [due_now, due_later_today, not_due])

    assert [(item.item_id, item.reason) for item in resolutions] == [
        (items[2].id, "not_due")
    ]


def test_learning_member_drops_when_its_step_is_not_yet_due() -> None:
    # REVIEW availability covers the study day; LEARNING stays minute-level.
    card = _card(
        1,
        state=State.LEARNING,
        due=NOW + timedelta(minutes=10),
        last_review=NOW - timedelta(minutes=5),
    )

    resolutions = _resolve([_item(card)], [card])

    assert [resolution.reason for resolution in resolutions] == ["not_due"]


def test_a_card_due_exactly_now_is_still_due() -> None:
    card = _card(1, due=NOW)
    assert _resolve([_item(card)], [card]) == ()


def test_same_day_learning_repetition_stays_pending() -> None:
    # Reviewed in the stream, so it is due again in ten minutes; by the time
    # the set is resumed the next step has elapsed.
    card = _card(
        1,
        state=State.LEARNING,
        due=NOW - timedelta(seconds=1),
        last_review=NOW - timedelta(minutes=10),
    )
    item = _item(card, source_kind="normal")
    assert _resolve([item], [card]) == ()


def test_missing_soft_deleted_suspended_and_buried_members_resolve() -> None:
    present = _card(1, due=NOW - timedelta(minutes=1))
    deleted = _card(2, due=NOW - timedelta(minutes=1))
    suspended = _card(3, due=NOW - timedelta(minutes=1))
    buried = _card(4, due=NOW - timedelta(minutes=1))
    missing = _card(5, due=NOW - timedelta(minutes=1))
    items = [_item(card) for card in (present, deleted, suspended, buried, missing)]

    resolutions = _resolve(
        items,
        [present, deleted, suspended, buried],
        active={present.id, suspended.id, buried.id},
        suspended={suspended.id},
        buried={buried.id},
    )

    reasons = {resolution.item_id: resolution.reason for resolution in resolutions}
    assert reasons == {
        items[1].id: "missing",
        items[2].id: "suspended",
        items[3].id: "buried",
        items[4].id: "missing",
    }
    assert items[0].id not in reasons


def test_ahead_member_is_resolved_by_last_review_after_the_snapshot() -> None:
    reviewed_elsewhere = _card(
        1,
        due=NOW + timedelta(days=2),
        last_review=NOW - timedelta(minutes=5),
    )
    untouched = _card(
        2,
        due=NOW + timedelta(days=2),
        last_review=QUEUE_AS_OF - timedelta(days=3),
    )
    items = [
        _item(reviewed_elsewhere, source_kind="ahead"),
        _item(untouched, source_kind="ahead"),
    ]

    resolutions = _resolve(items, [reviewed_elsewhere, untouched])

    assert [(item.item_id, item.reason) for item in resolutions] == [
        (items[0].id, "reviewed_elsewhere")
    ]


def test_a_last_review_exactly_at_the_snapshot_does_not_resolve() -> None:
    card = _card(
        1,
        due=NOW + timedelta(days=2),
        last_review=QUEUE_AS_OF,
    )
    item = _item(card, source_kind="ahead")
    assert _resolve([item], [card]) == ()


def test_filtered_member_is_not_resolved_by_being_not_due() -> None:
    card = _card(1, due=NOW + timedelta(days=5))
    item = _item(card, source_kind="filtered")
    assert _resolve([item], [card]) == ()


def test_filtered_member_reviewed_elsewhere_is_resolved() -> None:
    card = _card(
        1,
        due=NOW + timedelta(days=5),
        last_review=NOW - timedelta(minutes=1),
    )
    item = _item(card, source_kind="filtered")
    resolutions = _resolve([item], [card])
    assert [resolution.reason for resolution in resolutions] == [
        "reviewed_elsewhere"
    ]


def test_reviewed_and_skipped_items_are_ignored() -> None:
    due_now = _card(1, due=NOW - timedelta(minutes=1))
    not_due = _card(2, due=NOW + timedelta(hours=1))
    items = [
        _item(due_now, status="reviewed"),
        _item(not_due, status="skipped"),
    ]
    assert _resolve(items, [due_now, not_due]) == ()
