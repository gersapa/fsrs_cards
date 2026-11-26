"""One-step undo removes the latest review and restores the card."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.reviews.models import review_undo_snapshots
from fsrs_cards_api.infrastructure.sessions.models import review_session_items
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.errors import (
    ReviewNotFound,
    ReviewNotLatest,
    ReviewUndoConflict,
    ReviewUndoSessionClosed,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)
DETERMINISTIC = SessionSettings(randomization_mode="off")


def _basic(
    content: ContentService,
    user: object,
    *,
    front: str,
    tags: tuple[str, ...] = (),
):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,  # type: ignore[arg-type]
            fields={"front": front, "back": "A"},
            tags=tags,
        ),
    )


def _as_review(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime = NOW - timedelta(days=1),
    lapses: int = 0,
    tags: tuple[str, ...] = (),
) -> tuple[UUID, UUID]:
    note = _basic(content, user, front=front, tags=tags)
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
                due=due,
                last_review=NOW - timedelta(days=10),
                updated_at=NOW,
                reps=5,
                lapses=lapses,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id, note.note.id


def _card(context: AppContext, user: object, card_id: UUID):
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        return card


def _submit(
    reviews: ReviewSubmissionService,
    user: object,
    card_id: UUID,
    *,
    rating: int = 3,
    session_id: UUID | None = None,
    presentation_id: UUID | None = None,
    at: datetime | None = None,
    review_log_id: UUID | None = None,
):
    return reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=session_id,
            card_id=card_id,
            rating=rating,
            presentation_id=presentation_id,
            at=at,
            review_log_id=review_log_id,
        ),
    )


def _start(
    sessions: SessionService,
    user: object,
    *,
    card_ids: tuple[UUID, ...],
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(
                card_ids=tuple(CardId(card_id) for card_id in card_ids),
            ),
            settings=DETERMINISTIC,
            seed=42,
        ),
    )


def _logs(context: AppContext, user: object, card_id: UUID):
    with context.uow_factory() as uow:
        return list(
            uow.review_logs.list_for_card(  # type: ignore[arg-type]
                user,
                CardId(card_id),
            )
        )


def test_stream_undo_restores_the_card_and_removes_the_log(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _note_id = _as_review(context, content, user, front="undo stream")
    before = _card(context, user, card_id)

    submission = _submit(reviews, user, card_id)
    log_id = submission.result.log.id

    undo = reviews.undo(user, log_id)  # type: ignore[arg-type]

    assert undo.session is None
    assert undo.log.id == log_id
    restored = _card(context, user, card_id)
    assert restored.state is before.state
    assert restored.step == before.step
    assert restored.stability == before.stability
    assert restored.difficulty == before.difficulty
    assert restored.due == before.due
    assert restored.last_review == before.last_review
    assert restored.reps == before.reps
    assert restored.lapses == before.lapses
    assert restored.version == before.version + 2
    assert _logs(context, user, card_id) == []


def test_undo_restores_a_new_card_and_returns_the_allowance(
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
        new_per_day=1,
    )
    first_id, _ = _as_review(context, content, user, front="first")
    second_note = _basic(content, user, front="second")
    second_id = second_note.cards[0].card.id

    # A new card can be reviewed; the second new card cannot exceed the limit.
    first = _submit(reviews, user, second_id)
    assert first.result.log.rating
    reviews.undo(user, first.result.log.id)  # type: ignore[arg-type]
    second = _submit(reviews, user, second_id)
    assert second.result.log.id != first.result.log.id
    # The review-state card is unaffected by the new-card allowance.
    assert _submit(reviews, user, first_id).result.log.rating


def test_undo_rejects_anything_but_the_latest_review(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="latest")
    # One shared instant makes the timestamp tie deterministic. The card's
    # append order, not the clock, must decide which review is latest.
    at = NOW
    first = _submit(reviews, user, card_id, at=at)
    _submit(reviews, user, card_id, at=at)

    with pytest.raises(ReviewNotLatest):
        reviews.undo(user, first.result.log.id)  # type: ignore[arg-type]
    with pytest.raises(ReviewNotFound):
        reviews.undo(user, uuid4())  # type: ignore[arg-type]


def test_undo_accepts_the_latest_of_two_reviews_with_one_timestamp(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="latest tie")
    at = NOW
    first = _submit(reviews, user, card_id, at=at)
    second = _submit(reviews, user, card_id, at=at)

    with pytest.raises(ReviewNotLatest):
        reviews.undo(user, first.result.log.id)  # type: ignore[arg-type]

    undo = reviews.undo(user, second.result.log.id)  # type: ignore[arg-type]

    assert undo.log.id == second.result.log.id
    assert [log.id for log in _logs(context, user, card_id)] == [first.result.log.id]


def test_undo_rejects_a_card_changed_after_the_review(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="changed")
    submission = _submit(reviews, user, card_id)
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(card, due=card.due + timedelta(days=30)),
            expected_version=card.version,
        )
        uow.commit()

    with pytest.raises(ReviewUndoConflict):
        reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]


def test_session_undo_returns_the_item_to_planned(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="session")
    state = _start(sessions, user, card_ids=(card_id,))
    submission = _submit(reviews, user, card_id, session_id=state.session.id)

    undo = reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    assert undo.session is not None
    assert undo.session.session.status == "active"
    item = next(entry for entry in undo.session.items if entry.card.id == card_id)
    assert item.item.status == "planned"
    assert item.item.log_id is None
    assert undo.session.counts.reviewed == 0
    assert undo.session.counts.planned == 1


def test_undo_reopens_a_session_completed_by_the_review(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="final")
    state = _start(sessions, user, card_ids=(card_id,))
    submission = _submit(reviews, user, card_id, session_id=state.session.id)
    ended = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert ended.session.status == "ended"
    assert ended.session.ended_reason == "completed"

    undo = reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    assert undo.session is not None
    assert undo.session.session.status == "active"
    assert undo.session.session.ended_at is None
    assert undo.session.session.ended_reason is None


def test_undo_refuses_after_a_manual_end(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    first_id, _ = _as_review(context, content, user, front="manual first")
    second_id, _ = _as_review(context, content, user, front="manual second")
    state = _start(sessions, user, card_ids=(first_id, second_id))
    submission = _submit(reviews, user, first_id, session_id=state.session.id)
    sessions.end_session(user, state.session.id)  # type: ignore[arg-type]

    with pytest.raises(ReviewUndoSessionClosed):
        reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]


def test_undo_refuses_after_a_newer_session_exists(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    older_id, _ = _as_review(context, content, user, front="older")
    older = _start(sessions, user, card_ids=(older_id,))
    submission = _submit(reviews, user, older_id, session_id=older.session.id)

    newer_id, _ = _as_review(context, content, user, front="newer")
    newer = _start(sessions, user, card_ids=(newer_id,))
    sessions.pause_session(user, newer.session.id)  # type: ignore[arg-type]

    with pytest.raises(ReviewUndoSessionClosed):
        reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]


def test_undo_allows_a_paused_session(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    first_id, _ = _as_review(context, content, user, front="pause first")
    second_id, _ = _as_review(context, content, user, front="pause second")
    state = _start(sessions, user, card_ids=(first_id, second_id))
    submission = _submit(reviews, user, first_id, session_id=state.session.id)
    sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]

    undo = reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    assert undo.session is not None
    assert undo.session.session.status == "paused"
    assert undo.session.counts.planned == 2


def test_undo_resets_a_multiple_choice_presentation(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    presentations: PresentationService,
) -> None:
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=content.list_decks(user)[0].id,  # type: ignore[arg-type]
            fields={
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "choice_3": "6",
                "correct": "a",
            },
        ),
    )
    card_id = note.cards[0].card.id
    served = presentations.serve(user, card_id, None)  # type: ignore[arg-type]
    correct = next(option.id for option in note.options if option.is_correct)
    presentations.answer(
        user,  # type: ignore[arg-type]
        served.presentation_id,
        selected_option_ids=[correct],
    )
    submission = _submit(
        reviews,
        user,
        card_id,
        presentation_id=served.presentation_id,
    )
    assert _logs(context, user, card_id)

    reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    view = presentations.get(user, served.presentation_id)  # type: ignore[arg-type]
    assert view.answered_at is None
    assert view.review_log_id is None
    assert view.is_correct is None
    assert not any(option.selected for option in view.options)


def test_undo_reverses_an_automatic_leech_suspension(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="leech suspend")
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset_options(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=0,
        leech_threshold=1,
        leech_action="suspend",
    )

    submission = _submit(reviews, user, card_id, rating=1)
    assert content.is_card_suspended(user, card_id) is True  # type: ignore[arg-type]

    reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    assert content.is_card_suspended(user, card_id) is False  # type: ignore[arg-type]


def test_undo_reverses_an_added_leech_tag_but_keeps_a_preexisting_one(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    added_id, added_note = _as_review(context, content, user, front="tag added")
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset_options(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=0,
        leech_threshold=1,
        leech_action="tag",
    )
    submission = _submit(reviews, user, added_id, rating=1)
    assert "leech" in content.get_note(user, added_note).note.tags  # type: ignore[arg-type]
    _submit(
        reviews,
        user,
        added_id,
        rating=1,
        review_log_id=submission.result.log.id,
    )
    reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]
    assert "leech" not in content.get_note(user, added_note).note.tags  # type: ignore[arg-type]

    kept_id, kept_note = _as_review(
        context,
        content,
        user,
        front="tag kept",
        tags=("leech",),
    )
    kept = _submit(reviews, user, kept_id, rating=1)
    reviews.undo(user, kept.result.log.id)  # type: ignore[arg-type]
    assert "leech" in content.get_note(user, kept_note).note.tags  # type: ignore[arg-type]


def test_one_snapshot_per_card_and_it_disappears_with_the_undo(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="snapshot")
    first = _submit(reviews, user, card_id)
    with context.session_factory() as session:
        count = session.execute(
            select(func.count())
            .select_from(review_undo_snapshots)
            .where(review_undo_snapshots.c.user_id == user)
        ).scalar_one()
    assert count == 1

    reviews.undo(user, first.result.log.id)  # type: ignore[arg-type]
    with context.session_factory() as session:
        count = session.execute(
            select(func.count())
            .select_from(review_undo_snapshots)
            .where(review_undo_snapshots.c.user_id == user)
        ).scalar_one()
    assert count == 0


def test_session_item_log_link_is_cleared_before_the_log_is_removed(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    sessions: SessionService,
) -> None:
    card_id, _ = _as_review(context, content, user, front="link")
    state = _start(sessions, user, card_ids=(card_id,))
    submission = _submit(reviews, user, card_id, session_id=state.session.id)
    reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    with context.session_factory() as session:
        rows = session.execute(
            select(review_session_items.c.status, review_session_items.c.log_id)
            .where(review_session_items.c.card_id == card_id)
        ).all()
    assert rows == [("planned", None)]
    assert not _logs(context, user, card_id)
