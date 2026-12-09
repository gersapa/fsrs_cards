"""Preset-scoped reschedule (DO-5) integration tests."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId
from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import card_schedule_changes
from fsrs_cards_api.modules.content.models import CreateNoteCommand, NoteView
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.errors import (
    PresetRescheduleBusy,
    PresetRescheduleConflict,
    PresetRescheduleDisabled,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService

NOW = datetime.now(UTC)
PROGRESS_ID = "01234567-abcd-4abc-8abc-0123456789ab"
SECOND_PROGRESS_ID = "11234567-abcd-4abc-8abc-0123456789ab"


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


def _review_with_log(
    context: AppContext,
    content: ContentService,
    reviews: ReviewSubmissionService,
    user: object,
    *,
    front: str,
) -> UUID:
    card_id = _as_review(context, content, user, front=front)
    _submit(reviews, user, card_id)
    return card_id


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


def _due(context: AppContext, user: object, card_id: UUID) -> datetime:
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
    assert card is not None
    return card.due


def _set_switch(
    content: ContentService,
    user: object,
    preset_id: UUID,
    *,
    enabled: bool,
) -> None:
    options = content.get_preset_options(user, preset_id)  # type: ignore[arg-type]
    content.update_preset_options(
        user,  # type: ignore[arg-type]
        preset_id,
        expected_version=options.version,
        reschedule_on_change=enabled,
    )


def test_preset_reschedule_replays_active_cards_and_skips_the_rest(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)

    active_id = _review_with_log(
        context, content, reviews, user, front="active"
    )
    suspended_id = _review_with_log(
        context, content, reviews, user, front="suspended"
    )
    content.suspend_card(user, suspended_id)  # type: ignore[arg-type]
    new_note = _basic(content, user, front="new")
    new_id = new_note.cards[0].card.id

    current = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=current.version,
        desired_retention=0.80,
    )

    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]
    assert scope.reschedule_on_change is True
    assert scope.counts.active_review == 1
    assert scope.counts.suspended == 1
    assert scope.counts.new == 1
    assert scope.counts.review_scope == 2

    logs_before = (
        _log_count(context, user, active_id),
        _log_count(context, user, suspended_id),
        _log_count(context, user, new_id),
    )
    audit_before = _schedule_change_count(context, user)
    due_before = _due(context, user, active_id)

    report = reviews.preset_reschedule(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_preset_version=scope.preset_version,
        progress_id=PROGRESS_ID,
    )

    assert report.status == "completed"
    assert report.eligible == 2
    assert report.processed == 2
    assert report.skipped == 1
    assert report.failed == 0
    assert report.postponed + report.advanced + report.unchanged == 1
    assert _due(context, user, active_id) != due_before
    assert (
        _log_count(context, user, active_id),
        _log_count(context, user, suspended_id),
        _log_count(context, user, new_id),
    ) == logs_before
    assert _schedule_change_count(context, user) == audit_before


def test_preset_reschedule_is_stable_on_a_second_run(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    _review_with_log(context, content, reviews, user, front="stable")

    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]
    first = reviews.preset_reschedule(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_preset_version=scope.preset_version,
        progress_id=PROGRESS_ID,
    )
    second = reviews.preset_reschedule(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_preset_version=scope.preset_version,
        progress_id=SECOND_PROGRESS_ID,
    )

    assert first.status == "completed"
    assert second.status == "completed"
    assert second.unchanged == second.processed
    assert second.postponed == 0
    assert second.advanced == 0


def test_preset_reschedule_requires_the_switch(
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]
    assert scope.reschedule_on_change is False

    with pytest.raises(PresetRescheduleDisabled):
        reviews.preset_reschedule(
            user,  # type: ignore[arg-type]
            preset.id,
            expected_preset_version=scope.preset_version,
            progress_id=PROGRESS_ID,
        )


def test_preset_reschedule_rejects_a_stale_version(
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]

    with pytest.raises(PresetRescheduleConflict):
        reviews.preset_reschedule(
            user,  # type: ignore[arg-type]
            preset.id,
            expected_preset_version=scope.preset_version - 1,
            progress_id=PROGRESS_ID,
        )


def test_preset_reschedule_rejects_a_second_run(
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]
    registry = reviews._reschedule_progress  # type: ignore[attr-defined]
    assert registry.begin(
        user,  # type: ignore[arg-type]
        preset.id,
        "abcdefgh-running",
        total=0,
    )

    with pytest.raises(PresetRescheduleBusy):
        reviews.preset_reschedule(
            user,  # type: ignore[arg-type]
            preset.id,
            expected_preset_version=scope.preset_version,
            progress_id=PROGRESS_ID,
        )
    registry.finish(user, "abcdefgh-running", phase="done")  # type: ignore[arg-type]


def test_preset_reschedule_stops_when_the_preset_changes_mid_run(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    _review_with_log(context, content, reviews, user, front="stopped")
    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]

    original = reviews.reschedule_from_history

    def _replay_then_change(*args, **kwargs):
        items = original(*args, **kwargs)
        current = content.list_presets(user)[0]  # type: ignore[arg-type]
        content.update_preset(
            user,  # type: ignore[arg-type]
            preset.id,
            expected_version=current.version,
            desired_retention=0.85,
        )
        return items

    monkeypatch.setattr(reviews, "reschedule_from_history", _replay_then_change)

    report = reviews.preset_reschedule(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_preset_version=scope.preset_version,
        progress_id=PROGRESS_ID,
    )

    assert report.status == "stopped"
    assert report.reason == "preset_changed"
    assert report.processed == 1


def test_preset_reschedule_cancels_between_batches(
    context: AppContext,
    content: ContentService,
    user: object,
    reviews: ReviewSubmissionService,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    _review_with_log(context, content, reviews, user, front="cancelled")
    scope = content.preset_reschedule_scope(user, preset.id)  # type: ignore[arg-type]

    original = reviews.reschedule_from_history

    def _replay_then_cancel(*args, **kwargs):
        items = original(*args, **kwargs)
        reviews.cancel_preset_reschedule(  # type: ignore[attr-defined]
            user,  # type: ignore[arg-type]
            preset.id,
            PROGRESS_ID,
        )
        return items

    monkeypatch.setattr(reviews, "reschedule_from_history", _replay_then_cancel)

    report = reviews.preset_reschedule(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_preset_version=scope.preset_version,
        progress_id=PROGRESS_ID,
    )

    assert report.status == "cancelled"
    assert report.reason == "cancelled"
    assert report.processed == 1
