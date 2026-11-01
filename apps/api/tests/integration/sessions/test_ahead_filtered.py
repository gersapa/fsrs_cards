"""Ahead and filtered session behavior over the real store."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import ScheduledAheadNotAllowed
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)
TOMORROW = NOW + timedelta(days=1)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Ahead deck",
        preset_id=preset_id,
    )


def _basic(
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
        ),
    )


def _review_card(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
    *,
    due: datetime,
) -> UUID:
    note = _basic(content, user, deck_id, front)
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


def _learning_card(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = _basic(content, user, deck_id, front)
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
                due=TOMORROW,
                last_review=NOW - timedelta(hours=1),
                updated_at=NOW,
                reps=1,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _find_item(state: SessionState, card_id: UUID):
    return next(item for item in state.items if item.card.id == card_id)


def test_ahead_logs_do_not_consume_normal_allowance(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        reviews_per_day=1,
    )
    deck = _deck(content, user)
    normal_card = _review_card(
        context,
        content,
        user,
        deck.id,
        "Normal",
        due=NOW - timedelta(minutes=5),
    )
    ahead_card = _review_card(
        context,
        content,
        user,
        deck.id,
        "Ahead",
        due=TOMORROW,
    )

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=3,
            allow_ahead=True,
        ),
    )
    assert state.counts.planned == 1
    with_ahead = sessions.add_ahead(
        user,  # type: ignore[arg-type]
        state.session.id,
        horizon_days=2,
        target_count=None,
    )
    assert with_ahead.counts.planned == 2
    assert _find_item(with_ahead, ahead_card).item.source_kind == "ahead"

    ahead_item = _find_item(with_ahead, ahead_card)
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=ahead_item.card.id,
            rating=3,
        ),
    )

    normal_item = _find_item(with_ahead, normal_card)
    result = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=normal_item.card.id,
            rating=3,
        ),
    )
    assert result.state is not None
    assert result.state.counts.reviewed == 2
    report = reviews.stats_summary(user)  # type: ignore[arg-type]
    assert report.kind_breakdown.get("ahead") == 1
    assert report.kind_breakdown.get("normal") == 1


def test_ahead_only_session_horizon_and_ordering(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    day_one_low = _review_card(
        context, content, user, deck.id, "D1 low", due=TOMORROW + timedelta(hours=3)
    )
    day_one_high = _review_card(
        context, content, user, deck.id, "D1 high", due=TOMORROW + timedelta(hours=1)
    )
    day_two = _review_card(
        context, content, user, deck.id, "D2", due=TOMORROW + timedelta(days=1)
    )
    beyond = _review_card(
        context, content, user, deck.id, "Beyond", due=NOW + timedelta(days=10)
    )
    content.set_card_priority(user, day_one_high, 5)  # type: ignore[arg-type]

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=3,
            allow_ahead=True,
            start_ahead=True,
            ahead_horizon_days=3,
        ),
    )
    selected = [item.card.id for item in state.items]
    assert day_one_high in selected
    assert day_one_low in selected
    assert day_two in selected
    assert beyond not in selected
    assert all(item.item.source_kind == "ahead" for item in state.items)
    assert selected.index(day_one_high) < selected.index(day_one_low) < selected.index(day_two)


def test_add_ahead_requires_the_flag(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    normal = _review_card(
        context, content, user, deck.id, "Now", due=NOW - timedelta(minutes=1)
    )
    _review_card(context, content, user, deck.id, "Ahead", due=TOMORROW)
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=3,
        ),
    )
    assert normal in {item.card.id for item in state.items}
    with pytest.raises(ScheduledAheadNotAllowed):
        sessions.add_ahead(user, state.session.id)  # type: ignore[arg-type]


def test_weighted_ahead_fills_the_target_remainder(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck_a = content.create_deck(user, name="A", preset_id=preset_id)  # type: ignore[arg-type]
    deck_b = content.create_deck(user, name="B", preset_id=preset_id)  # type: ignore[arg-type]
    _review_card(context, content, user, deck_a.id, "A due", due=NOW - timedelta(minutes=1))
    _review_card(context, content, user, deck_b.id, "B due", due=NOW - timedelta(minutes=1))
    _review_card(context, content, user, deck_a.id, "A ahead 1", due=TOMORROW)
    _review_card(context, content, user, deck_a.id, "A ahead 2", due=TOMORROW + timedelta(hours=1))
    _review_card(context, content, user, deck_b.id, "B ahead 1", due=TOMORROW)
    _review_card(context, content, user, deck_b.id, "B ahead 2", due=TOMORROW + timedelta(hours=1))

    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck_a.id, deck_b.id)),
            settings=DETERMINISTIC,
            seed=4,
            mode="weighted",
            target_count=4,
            weights={deck_a.id: 500, deck_b.id: 500},
            allow_ahead=True,
            start_ahead=True,
            ahead_horizon_days=2,
        ),
    )
    kinds = [item.item.source_kind for item in state.items]
    assert kinds.count("weighted") == 2
    assert kinds.count("ahead") == 2
    assert state.session.coverage_json["ahead"] == 2
    assert state.counts.planned == 4


def test_filtered_session_includes_all_states_but_no_new_by_default(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user)
    review = _review_card(context, content, user, deck.id, "R", due=NOW + timedelta(days=5))
    learning = _learning_card(context, content, user, deck.id, "L")
    new = _basic(content, user, deck.id, "N").cards[0].card.id
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=5,
            mode="filtered",
            include_new=False,
        ),
    )
    selected = {item.card.id for item in state.items}
    assert review in selected
    assert learning in selected
    assert new not in selected
    assert state.session.mode == "filtered"
    assert state.session.target_count is None
    assert all(item.item.source_kind == "filtered" for item in state.items)


def test_filtered_include_new_bypasses_limits_and_abandons_current(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    deck = _deck(content, user)
    new = _basic(content, user, deck.id, "N").cards[0].card.id
    future_review = _review_card(
        context, content, user, deck.id, "R", due=NOW + timedelta(days=5)
    )
    due_card = _review_card(
        context, content, user, deck.id, "Due", due=NOW - timedelta(minutes=1)
    )
    normal = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=5,
        ),
    )
    assert due_card in {item.card.id for item in normal.items}

    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=0,
        reviews_per_day=0,
    )

    filtered = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=5,
            mode="filtered",
            include_new=True,
        ),
    )
    selected = {item.card.id for item in filtered.items}
    assert new in selected
    assert future_review in selected
    assert due_card in selected
    previous = next(
        session
        for session in sessions.list_sessions(user, limit=10)  # type: ignore[arg-type]
        if session.id == normal.session.id
    )
    assert previous.status == "abandoned"

    new_item = _find_item(filtered, new)
    result = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=filtered.session.id,
            card_id=new_item.card.id,
            rating=3,
        ),
    )
    assert result.state is not None
    assert result.state.counts.reviewed == 1
    report = reviews.stats_summary(user)  # type: ignore[arg-type]
    assert report.kind_breakdown.get("filtered") == 1


def test_ahead_idempotent_retry_keeps_one_log(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user)
    card = _review_card(context, content, user, deck.id, "Ahead", due=TOMORROW)
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=DETERMINISTIC,
            seed=5,
            allow_ahead=True,
            start_ahead=True,
            ahead_horizon_days=2,
        ),
    )
    item = _find_item(state, card)
    log_id = uuid4()
    first = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            review_log_id=log_id,
        ),
    )
    retry = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            review_log_id=log_id,
        ),
    )
    assert first.result.log.id == retry.result.log.id == log_id
    assert len(reviews.history(user, card)) == 1  # type: ignore[arg-type]
    final = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert _find_item(final, card).item.log_id == log_id
