"""Read-only review stream composition (ADR 0045, Slice 13)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.queue import stream_seed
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
):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(content, user),
            fields={"front": front, "back": "A"},
        ),
    )


def _as_review(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime,
    deck_id: UUID | None = None,
) -> UUID:
    note = _basic(content, user, front=front, deck_id=deck_id)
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


def _as_learning(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime,
    deck_id: UUID | None = None,
) -> UUID:
    note = _basic(content, user, front=front, deck_id=deck_id)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(
                card,
                state=State.LEARNING,
                step=0,
                stability=2.0,
                difficulty=5.0,
                due=due,
                last_review=NOW - timedelta(hours=1),
                updated_at=NOW,
                reps=1,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def test_stream_matches_normal_session_candidates(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _as_learning(
        context,
        content,
        user,
        front="learning",
        due=NOW - timedelta(minutes=5),
    )
    _as_review(
        context,
        content,
        user,
        front="review",
        due=NOW - timedelta(days=1),
    )
    _basic(content, user, front="new")

    stream = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(),
            settings=SessionSettings(),
            seed=stream_seed(user, stream.study_day),  # type: ignore[arg-type]
        ),
    )

    assert [item.card.id for item in stream.items] == [
        item.card.id for item in state.items
    ]
    assert stream.counts.total == len(state.items)
    assert (stream.counts.learning, stream.counts.review, stream.counts.new) == (
        1,
        1,
        1,
    )


def _later_today(context: AppContext, user: object) -> datetime:
    """An instant later in the current study day."""
    with context.uow_factory() as uow:
        settings = uow.settings.get(user)  # type: ignore[arg-type]
        assert settings is not None
        calendar = settings.calendar
    now = datetime.now(UTC)
    day_end = calendar.day_end(calendar.study_day(now))
    return now + (day_end - now) / 2


def test_stream_includes_review_cards_due_later_today(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    # REVIEW availability covers the whole study day: fsrs_core keeps the
    # review's original time of day, but the scheduler's unit is the study day.
    card_id = _as_review(
        context,
        content,
        user,
        front="later today",
        due=_later_today(context, user),
    )

    stream = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]

    assert [item.card.id for item in stream.items] == [card_id]
    assert stream.counts.review == 1
    assert stream.counts.total == 1


def test_stream_waits_for_a_learning_step_due_later_today(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    # LEARNING steps stay minute-level; only REVIEW widens to the study day.
    card_id = _as_learning(
        context,
        content,
        user,
        front="learning later",
        due=_later_today(context, user),
    )

    stream = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]

    assert all(item.card.id != card_id for item in stream.items)
    assert stream.counts.total == 0


def test_stream_is_read_only_and_stable(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _as_review(
        context,
        content,
        user,
        front="stable",
        due=NOW - timedelta(days=1),
    )

    first = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]
    second = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]

    assert [item.card.id for item in first.items] == [
        item.card.id for item in second.items
    ]
    assert first.counts == second.counts
    assert not sessions.list_sessions(user)  # type: ignore[arg-type]
    with context.uow_factory() as uow:
        assert list(uow.review_logs.list_for_user(user)) == []  # type: ignore[arg-type]


def test_stream_scopes_to_deck_and_can_exclude_new(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    first_deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Stream one",
        preset_id=preset_id,
    )
    second_deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Stream two",
        preset_id=preset_id,
    )
    first_note = _basic(content, user, front="one", deck_id=first_deck.id)
    _basic(content, user, front="two", deck_id=second_deck.id)

    scoped = sessions.stream_queue(
        user,  # type: ignore[arg-type]
        SessionScope(deck_ids=(first_deck.id,)),
    )
    assert [item.card.id for item in scoped.items] == [
        first_note.cards[0].card.id
    ]

    without_new = sessions.stream_queue(
        user,  # type: ignore[arg-type]
        SessionScope(deck_ids=(first_deck.id,), include_new=False),
    )
    assert without_new.items == ()
    assert without_new.counts.total == 0


def test_stream_excludes_suspended_and_buried_cards(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    suspended_note = _basic(content, user, front="suspended")
    buried_note = _basic(content, user, front="buried")
    visible_note = _basic(content, user, front="visible")
    content.suspend_card(user, suspended_note.cards[0].card.id)  # type: ignore[arg-type]
    content.bury_card(user, buried_note.cards[0].card.id)  # type: ignore[arg-type]

    stream = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]
    assert [item.card.id for item in stream.items] == [
        visible_note.cards[0].card.id
    ]


def test_stream_applies_the_daily_new_limit(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=1,
    )
    _basic(content, user, front="first")
    _basic(content, user, front="second")

    stream = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]
    assert stream.counts.new == 1
    assert stream.counts.total == 1
