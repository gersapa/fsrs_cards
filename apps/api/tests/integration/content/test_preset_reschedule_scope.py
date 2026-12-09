"""Preset reschedule scope and keyset pagination."""

from __future__ import annotations

from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import UserId
from sqlalchemy import update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import cards
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService


def _review_card(
    context: AppContext,
    content: ContentService,
    user: UserId,
    *,
    front: str,
    preset_id: UUID | None = None,
) -> UUID:
    deck = content.list_decks(user)[0]
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": front, "back": "A"},
        ),
    )
    card_id = note.cards[0].card.id
    now = context.clock.now_utc()
    values: dict[str, object] = {
        "state": State.REVIEW.value,
        "step": None,
        "stability": 10.0,
        "difficulty": 5.0,
        "due": now,
        "last_review": now,
        "reps": 5,
    }
    if preset_id is not None:
        values["preset_id"] = preset_id
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.user_id == user, cards.c.card_id == card_id)
            .values(**values)
        )
        session.commit()
    return card_id


def test_scope_counts_skip_suspended_buried_new_and_other_presets(
    content: ContentService,
    context: AppContext,
    user: UserId,
) -> None:
    preset = content.list_presets(user)[0]
    other = content.create_preset(
        user,
        name="Other",
        desired_retention=0.8,
        learning_steps=(30,),
        relearning_steps=(60,),
        new_per_day=5,
        reviews_per_day=50,
    )
    review_a = _review_card(context, content, user, front="a")
    review_b = _review_card(context, content, user, front="b")
    _review_card(context, content, user, front="elsewhere", preset_id=other.id)
    suspended = _review_card(context, content, user, front="suspended")
    buried = _review_card(context, content, user, front="buried")
    content.suspend_card(user, suspended)
    content.bury_card(user, buried)
    new_note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,
            fields={"front": "new", "back": "A"},
        ),
    )

    scope = content.preset_reschedule_scope(user, preset.id)

    assert scope.preset_version == preset.version
    assert scope.reschedule_on_change is False
    counts = scope.counts
    assert counts.active_review == 2
    assert counts.new == 1
    assert counts.suspended == 1
    assert counts.buried == 1
    assert counts.review_scope == 4
    assert counts.total == counts.active_review + counts.new + counts.suspended + counts.buried
    assert new_note.cards[0].card.id not in {
        review_a,
        review_b,
    }


def test_page_is_keyset_ordered_and_gapless(
    content: ContentService,
    context: AppContext,
    user: UserId,
) -> None:
    preset = content.list_presets(user)[0]
    expected = {
        _review_card(context, content, user, front=f"card-{index}")
        for index in range(5)
    }

    collected: list[UUID] = []
    after: UUID | None = None
    while True:
        page = content.preset_reschedule_page(
            user,
            preset.id,
            after=after,
            limit=2,
        )
        if not page:
            break
        collected.extend(page)
        after = page[-1]

    assert len(collected) == 5
    assert len(set(collected)) == 5
    assert set(collected) == expected
    assert collected == sorted(collected)
