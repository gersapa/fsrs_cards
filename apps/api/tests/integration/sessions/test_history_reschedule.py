"""Full-history reschedule integration tests."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import card_schedule_changes
from fsrs_cards_api.modules.content.models import CreateNoteCommand, NoteView
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService

NOW = datetime.now(UTC)


def _basic(content: ContentService, user: object, *, front: str) -> NoteView:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": front, "back": "A"},
        ),
    )


def _as_review(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
) -> UUID:
    note = _basic(content, user, front=front)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(
                card,
                state=State.REVIEW,
                step=None,
                stability=10.0,
                difficulty=5.0,
                due=NOW - timedelta(days=1),
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _submit(
    reviews: ReviewSubmissionService,
    user: object,
    card_id: UUID,
) -> None:
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=None, card_id=card_id, rating=3),
    )


def _log_count(context: AppContext, user: object, card_id: UUID) -> int:
    with context.uow_factory() as uow:
        return len(
            uow.review_logs.list_for_card(user, CardId(card_id))  # type: ignore[arg-type]
        )


def _schedule_change_count(context: AppContext, user: object) -> int:
    with context.session_factory() as session:
        return int(
            session.scalar(
                select(func.count()).select_from(card_schedule_changes).where(
                    card_schedule_changes.c.user_id == user
                )
            )
            or 0
        )


def test_history_reschedule_replays_and_does_not_write_logs_or_audit(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _as_review(context, content, user, front="reschedule")
    _submit(reviews, user, card_id)

    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    assert preset.scheduler.desired_retention != 0.80
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        desired_retention=0.80,
    )

    logs_before = _log_count(context, user, card_id)
    audit_before = _schedule_change_count(context, user)

    items = reviews.reschedule_from_history(user, [card_id])  # type: ignore[arg-type]

    assert len(items) == 1
    item = items[0]
    assert item.outcome == "postponed"
    assert item.new_due is not None
    assert item.old_due != item.new_due
    assert item.new_stability is not None
    assert item.new_difficulty is not None
    assert _log_count(context, user, card_id) == logs_before
    assert _schedule_change_count(context, user) == audit_before


def test_history_reschedule_skips_non_review_and_suspended_cards(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    new_note = _basic(content, user, front="new")
    new_card_id = new_note.cards[0].card.id
    suspended_id = _as_review(context, content, user, front="suspended")
    content.suspend_card(user, suspended_id)  # type: ignore[arg-type]

    items = reviews.reschedule_from_history(
        user, [new_card_id, suspended_id]  # type: ignore[arg-type]
    )

    assert [item.outcome for item in items] == ["skipped", "skipped"]
    assert items[0].message == "Only review-state cards are rescheduled."
    assert items[1].message == "Card is suspended."
