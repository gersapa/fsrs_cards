"""Sessionless review submission (ADR 0045, Slice 13)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.errors import DailyLimitExceeded
from fsrs_core.kernel.ids import CardId, ReviewLogId
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.sessions.models import review_session_items
from fsrs_cards_api.modules.content.errors import (
    CardDefinitionNotFound,
    CardSuspended,
)
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteView,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.models import SessionScope, SessionSettings
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)


def _deck_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _basic(
    content: ContentService,
    user: object,
    *,
    front: str,
    deck_id: UUID | None = None,
) -> NoteView:
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(content, user),
            fields={"front": front, "back": "A"},
        ),
    )


def _mc_note(content: ContentService, user: object) -> NoteView:
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=_deck_id(content, user),
            fields={
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "choice_3": "6",
                "correct": "a",
            },
        ),
    )


def _as_review(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime = NOW - timedelta(days=1),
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
                due=due,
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
    *,
    rating: int = 3,
    review_log_id: UUID | None = None,
    presentation_id: UUID | None = None,
    bypass_limits: bool = False,
):
    return reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=None,
            card_id=card_id,
            rating=rating,
            review_log_id=review_log_id,
            presentation_id=presentation_id,
            bypass_limits=bypass_limits,
        ),
    )


def test_sessionless_review_writes_log_without_session_item(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _as_review(context, content, user, front="stream")
    log_id = uuid4()

    submission = _submit(reviews, user, card_id, review_log_id=log_id)

    assert submission.state is None
    with context.uow_factory() as uow:
        logs = list(
            uow.review_logs.list_for_card(  # type: ignore[arg-type]
                user,
                CardId(card_id),
            )
        )
    assert [log.id for log in logs] == [ReviewLogId(log_id)]
    with context.session_factory() as session:
        items = session.execute(
            select(func.count())
            .select_from(review_session_items)
            .where(review_session_items.c.user_id == user)
        ).scalar_one()
    assert items == 0
    assert not context.session_service.list_sessions(user)  # type: ignore[arg-type]


def test_sessionless_review_is_idempotent(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _as_review(context, content, user, front="retry")
    log_id = uuid4()

    first = _submit(reviews, user, card_id, review_log_id=log_id)
    second = _submit(reviews, user, card_id, review_log_id=log_id)

    assert first.result.log.id == second.result.log.id == ReviewLogId(log_id)
    with context.uow_factory() as uow:
        logs = list(
            uow.review_logs.list_for_card(  # type: ignore[arg-type]
                user,
                CardId(card_id),
            )
        )
    assert len(logs) == 1


def test_sessionless_review_rejects_deleted_and_suspended_cards(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    suspended_id = _as_review(context, content, user, front="suspended")
    content.suspend_card(user, suspended_id)  # type: ignore[arg-type]
    with pytest.raises(CardSuspended):
        _submit(reviews, user, suspended_id)

    deleted_id = _as_review(context, content, user, front="deleted")
    content.delete_card(user, deleted_id)  # type: ignore[arg-type]
    with pytest.raises(CardDefinitionNotFound):
        _submit(reviews, user, deleted_id)


def test_sessionless_review_enforces_the_daily_limit(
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
        reviews_per_day=1,
    )
    first_id = _as_review(context, content, user, front="first")
    second_id = _as_review(context, content, user, front="second")

    _submit(reviews, user, first_id)
    with pytest.raises(DailyLimitExceeded):
        _submit(reviews, user, second_id)
    # Forced review: the same card is accepted with the claim bypass.
    forced = _submit(reviews, user, second_id, bypass_limits=True)
    assert forced.state is None


def test_daily_limit_refusal_keeps_its_api_contract(
    context: AppContext,
    content: ContentService,
    user: object,
    client: TestClient,
) -> None:
    """The guest batch's 409 branch relies on this exact envelope and retry.

    The e2e refusal is simulated so it is deterministic; this test pins the
    real HTTP status and error code the client matches on (ADR 0252).
    """
    deck_id = _deck_id(content, user)
    limited = client.patch(
        f"/v1/decks/{deck_id}",
        json={"reviews_per_day": 1},
    )
    assert limited.status_code == 200, limited.text
    first_id = _as_review(context, content, user, front="api limit first")
    second_id = _as_review(context, content, user, front="api limit second")

    first = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(first_id), "rating": 3},
    )
    assert first.status_code == 200, first.text

    refused = client.post(
        "/v1/reviews",
        json={"session_id": None, "card_id": str(second_id), "rating": 3},
    )
    assert refused.status_code == 409, refused.text
    assert refused.json()["error"]["code"] == "daily_limit_exceeded"

    forced = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": str(second_id),
            "rating": 3,
            "bypass_limits": True,
        },
    )
    assert forced.status_code == 200, forced.text
    assert forced.json()["session"] is None


def test_forced_future_review_submit_and_undo_restores_the_n_state(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _as_review(
        context,
        content,
        user,
        front="forced future",
        due=NOW + timedelta(days=10),
    )
    scope = SessionScope()
    settings = SessionSettings()

    def forced_ids() -> set[UUID]:
        candidates, _ = sessions.stream_candidates(
            user, scope, settings, now=NOW, mode="forced"
        )
        return {candidate.card.id for candidate in candidates}

    # Not due, but not reviewed today, so Forced serves it.
    assert forced_ids() == {card_id}

    submission = _submit(reviews, user, card_id, bypass_limits=True)

    assert submission.state is None
    assert forced_ids() == set()

    reviews.undo(user, submission.result.log.id)  # type: ignore[arg-type]

    # Undo restores the card without today's log, so Forced serves it again.
    assert forced_ids() == {card_id}


def test_sessionless_presentation_links_to_the_review(
    content: ContentService,
    user: object,
    presentations: PresentationService,
    reviews: ReviewSubmissionService,
) -> None:
    note = _mc_note(content, user)
    card_id = note.cards[0].card.id
    served = presentations.serve(user, card_id, None)  # type: ignore[arg-type]
    correct_option = next(option.id for option in note.options if option.is_correct)
    presentations.answer(
        user,  # type: ignore[arg-type]
        served.presentation_id,
        selected_option_ids=[correct_option],
    )
    log_id = uuid4()

    _submit(
        reviews,
        user,
        card_id,
        review_log_id=log_id,
        presentation_id=served.presentation_id,
    )

    linked = presentations.get(user, served.presentation_id)  # type: ignore[arg-type]
    assert linked.review_log_id == log_id


def test_stats_report_stream_reviews_as_normal(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    card_id = _as_review(context, content, user, front="counted")
    _submit(reviews, user, card_id)

    report = reviews.stats_summary(user)  # type: ignore[arg-type]
    assert report.kind_breakdown == {"normal": 1}
