"""Reset (Forget) must keep review logs append-only with unique sequences.

A reset returns the card to NEW and zeroes its FSRS ``reps`` while the review
logs stay in place. The log ``sequence`` is the card's append order, so the
next review after a reset must not reuse a sequence that already exists.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService

NOW = datetime.now(UTC)


def _basic(
    content: ContentService,
    user: object,
    *,
    front: str = "reset",
) -> UUID:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": front, "back": "A"},
        ),
    )
    return note.cards[0].card.id


def _submit(
    reviews: ReviewSubmissionService,
    user: object,
    card_id: UUID,
):
    return reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=None, card_id=card_id, rating=3),
    )


def _logs(context: AppContext, user: object, card_id: UUID):
    with context.uow_factory() as uow:
        return tuple(
            uow.review_logs.list_for_card(user, CardId(card_id))  # type: ignore[arg-type]
        )


def _card(context: AppContext, user: object, card_id: UUID):
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        return card


def test_review_after_reset_gets_a_unique_sequence(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _basic(content, user)
    first = _submit(reviews, user, card_id)
    assert first.result.log.sequence == 0

    content.reset_card(user, card_id)  # type: ignore[arg-type]
    assert _card(context, user, card_id).reps == 0

    second = _submit(reviews, user, card_id)

    assert second.result.log.sequence == 1
    assert [log.sequence for log in _logs(context, user, card_id)] == [0, 1]
    assert _card(context, user, card_id).reps == 1


def test_undo_after_reset_restores_the_new_card(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _basic(content, user)
    _submit(reviews, user, card_id)
    content.reset_card(user, card_id)  # type: ignore[arg-type]
    second = _submit(reviews, user, card_id)

    reviews.undo(user, second.result.log.id)  # type: ignore[arg-type]

    card = _card(context, user, card_id)
    assert card.state is State.NEW
    assert card.reps == 0
    assert [log.sequence for log in _logs(context, user, card_id)] == [0]


def test_history_reschedule_replays_only_the_current_episode(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        learning_steps=(),
    )

    card_id = _basic(content, user)
    _submit(reviews, user, card_id)
    content.reset_card(user, card_id)  # type: ignore[arg-type]
    _submit(reviews, user, card_id)
    assert _card(context, user, card_id).state is State.REVIEW

    # Make the reschedule a real replay without changing the preset version,
    # so every log still verifies against the current configuration.
    content.reschedule_card(user, card_id, days=3)  # type: ignore[arg-type]

    items = reviews.reschedule_from_history(user, [card_id])  # type: ignore[arg-type]

    assert items[0].outcome != "failed", items[0].message
