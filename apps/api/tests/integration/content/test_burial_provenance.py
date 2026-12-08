"""Automatic-burial provenance and undo cleanup (DO-1)."""

from __future__ import annotations

from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import card_burials
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand


def _deck_id(content: ContentService, user: UserId) -> UUID:
    return content.list_decks(user)[0].id


def _reversed_note(content: ContentService, user: UserId):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_deck_id(content, user),
            fields={"front": "Front", "back": "Back"},
        ),
    )


def _bury(
    context: AppContext,
    content: ContentService,
    user: UserId,
    card_id: UUID,
    *,
    reason: str,
    source_log_id: UUID | None = None,
) -> None:
    now = context.clock.now_utc()
    settings = content.get_settings(user)
    day = settings.calendar.study_day(now)
    until_day = settings.calendar.add_days(day, 1).value.isoformat()
    factory = SqlContentUnitOfWorkFactory(context.session_factory)
    with factory() as uow:
        uow.burials.bury(
            user,
            card_id,
            now=now,
            until_day=until_day,
            reason=reason,  # type: ignore[arg-type]
            source_log_id=source_log_id,
        )
        uow.commit()


def test_auto_burial_preserves_manual_and_undo_removes_auto(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _reversed_note(content, user)
    first, second = note.cards[0].card, note.cards[1].card
    result = context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=None,
            card_id=first.id,
            rating=3,
        ),
    )
    log_id = result.result.log.id

    _bury(context, content, user, second.id, reason="manual")
    _bury(
        context,
        content,
        user,
        second.id,
        reason="auto",
        source_log_id=log_id,
    )
    with context.session_factory() as session:
        reason, source = session.execute(
            select(
                card_burials.c.reason,
                card_burials.c.source_log_id,
            ).where(
                card_burials.c.card_id == second.id,
            )
        ).one()
    assert reason == "manual"
    assert source is None

    content.unbury_card(user, second.id)
    _bury(
        context,
        content,
        user,
        second.id,
        reason="auto",
        source_log_id=log_id,
    )
    assert second.id in content.buried_card_ids(user, [second.id])

    context.review_service.undo(user, log_id)

    assert second.id not in content.buried_card_ids(user, [second.id])
