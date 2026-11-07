"""Composable sets, pause-instead-of-abandon, and reconciliation (Slice 15)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _preset_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].preset_id  # type: ignore[arg-type]


def _deck(
    content: ContentService,
    user: object,
    name: str,
    parent_id: UUID | None = None,
):
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=_preset_id(content, user),
        parent_id=parent_id,
    )


def _card_in_state(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
    *,
    state: State = State.REVIEW,
    due: datetime,
    last_review: datetime | None = None,
    tags: tuple[str, ...] = (),
) -> UUID:
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
            tags=tags,
        ),
    )
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(
                card,
                state=state,
                step=0 if state in (State.LEARNING, State.RELEARNING) else None,
                stability=5.0,
                difficulty=5.0,
                due=due,
                last_review=last_review or NOW - timedelta(days=5),
                updated_at=NOW,
                reps=4,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _start(
    sessions: SessionService,
    user: object,
    *,
    scope: SessionScope | None = None,
    target: int | None = None,
    filtered: bool = False,
    weights: dict[UUID, int] | None = None,
    start_ahead: bool = False,
    horizon: int = 1,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope or SessionScope(),
            settings=DETERMINISTIC,
            seed=7,
            filtered=filtered,
            target_count=target,
            weights=weights,
            allow_ahead=start_ahead,
            start_ahead=start_ahead,
            ahead_horizon_days=horizon,
        ),
    )


def _stream_review(
    reviews: ReviewSubmissionService,
    user: object,
    card_id: UUID,
    *,
    rating: int = 3,
):
    return reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(session_id=None, card_id=card_id, rating=rating),
    )


def _statuses(sessions: SessionService, user: object) -> dict[UUID, str]:
    return {
        session.id: session.status
        for session in sessions.list_sessions(user, limit=50)  # type: ignore[arg-type]
    }


def test_starting_a_set_pauses_previous_sets_and_keeps_one_running(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "A")
    _card_in_state(context, content, user, deck.id, "One", due=NOW)
    _card_in_state(context, content, user, deck.id, "Two", due=NOW)

    first = _start(sessions, user)
    second = _start(sessions, user)
    third = _start(sessions, user)

    statuses = _statuses(sessions, user)
    assert statuses[first.session.id] == "paused"
    assert statuses[second.session.id] == "paused"
    assert statuses[third.session.id] == "active"
    assert sessions.get_active_state(user) is not None  # type: ignore[arg-type]


def test_resuming_a_set_pauses_the_running_one(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "A")
    _card_in_state(context, content, user, deck.id, "One", due=NOW)

    first = _start(sessions, user)
    second = _start(sessions, user)
    resumed = sessions.resume_session(user, first.session.id)  # type: ignore[arg-type]

    assert resumed.session.status == "active"
    statuses = _statuses(sessions, user)
    assert statuses[first.session.id] == "active"
    assert statuses[second.session.id] == "paused"


def test_member_reviewed_in_the_stream_is_dropped_on_resume(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user, "A")
    reviewed_card = _card_in_state(
        context, content, user, deck.id, "Reviewed", due=NOW
    )
    remaining_card = _card_in_state(
        context, content, user, deck.id, "Remaining", due=NOW
    )
    state = _start(sessions, user)
    sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]

    _stream_review(reviews, user, reviewed_card)

    resumed = sessions.resume_session(user, state.session.id)  # type: ignore[arg-type]

    assert resumed.session.status == "active"
    assert resumed.counts.planned == 1
    assert resumed.counts.reviewed == 0
    assert [
        item.card.id for item in resumed.items if item.item.status == "planned"
    ] == [CardId(remaining_card)]
    dropped = next(
        item for item in resumed.items if item.card.id == CardId(reviewed_card)
    )
    assert dropped.item.status == "skipped"
    assert len(reviews.history(user, reviewed_card)) == 1  # type: ignore[arg-type]


def test_ahead_member_reviewed_outside_is_resolved_by_last_review(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user, "A")
    ahead_card = _card_in_state(
        context,
        content,
        user,
        deck.id,
        "Ahead",
        due=NOW + timedelta(days=1),
        last_review=NOW - timedelta(days=10),
    )
    state = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(deck.id,)),
        start_ahead=True,
        horizon=2,
    )
    assert state.next_item is not None
    sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]

    _stream_review(reviews, user, ahead_card)
    resumed = sessions.resume_session(user, state.session.id)  # type: ignore[arg-type]

    assert resumed.session.status == "ended"
    assert resumed.session.ended_reason == "completed"
    assert resumed.counts.planned == 0
    assert all(item.item.status != "planned" for item in resumed.items)


def test_resuming_a_set_with_nothing_left_completes_it(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _deck(content, user, "A")
    card = _card_in_state(context, content, user, deck.id, "Only", due=NOW)
    state = _start(sessions, user)
    sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]

    _stream_review(reviews, user, card)
    resumed = sessions.resume_session(user, state.session.id)  # type: ignore[arg-type]

    assert resumed.session.status == "ended"
    assert resumed.session.ended_reason == "completed"
    assert resumed.counts.remaining == 0
    assert sessions.get_active_state(user) is None  # type: ignore[arg-type]


def test_a_suspended_member_is_dropped_on_resume(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "A")
    suspended_card = _card_in_state(
        context, content, user, deck.id, "Suspended", due=NOW
    )
    _card_in_state(context, content, user, deck.id, "Kept", due=NOW)
    state = _start(sessions, user)
    sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]
    content.suspend_card(user, suspended_card)  # type: ignore[arg-type]

    resumed = sessions.resume_session(user, state.session.id)  # type: ignore[arg-type]

    assert resumed.counts.planned == 1
    dropped = next(
        item for item in resumed.items if item.card.id == CardId(suspended_card)
    )
    assert dropped.item.status == "skipped"


def test_target_caps_a_normal_set(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "A")
    for index in range(4):
        _card_in_state(context, content, user, deck.id, f"Q{index}", due=NOW)

    state = _start(sessions, user, target=2)

    assert state.counts.planned == 2
    assert state.session.target_count == 2
    assert state.session.coverage_json["effective_target"] == 2


def test_target_caps_a_filtered_set(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "A")
    for index in range(4):
        _card_in_state(
            context,
            content,
            user,
            deck.id,
            f"Q{index}",
            due=NOW + timedelta(days=5),
        )

    state = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(deck.id,)),
        filtered=True,
        target=3,
    )

    assert state.counts.planned == 3
    assert all(item.item.source_kind == "filtered" for item in state.items)


def test_filtered_weighted_allocates_over_top_level_branches(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _deck(content, user, "Alpha")
    deck_b = _deck(content, user, "Beta")
    child_a = _deck(content, user, "Child", parent_id=deck_a.id)
    for index in range(3):
        _card_in_state(
            context, content, user, deck_a.id, f"A{index}",
            due=NOW + timedelta(days=5),
        )
        _card_in_state(
            context, content, user, child_a.id, f"AC{index}",
            due=NOW + timedelta(days=5),
        )
        _card_in_state(
            context, content, user, deck_b.id, f"B{index}",
            due=NOW + timedelta(days=5),
        )

    state = _start(
        sessions,
        user,
        filtered=True,
        target=8,
        weights={deck_a.id: 700, deck_b.id: 300},
    )

    coverage = state.session.coverage_json
    allocations = {
        item["deck_id"]: item["allocated"] for item in coverage["decks"]
    }
    # Alpha's branch owns its child deck: six eligible cards; Beta has three.
    assert allocations == {str(deck_a.id): 6, str(deck_b.id): 2}
    assert coverage["effective_target"] == 8
    assert coverage["unallocated"] == 0
    assert all(item.item.source_kind == "filtered" for item in state.items)
    assert state.session.mode == "filtered"


def test_filtered_weighted_reports_shortfall_for_an_empty_branch(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _deck(content, user, "Alpha")
    deck_b = _deck(content, user, "Beta")
    for index in range(2):
        _card_in_state(
            context, content, user, deck_a.id, f"A{index}",
            due=NOW + timedelta(days=5),
        )

    state = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(deck_a.id, deck_b.id)),
        filtered=True,
        target=10,
        weights={deck_a.id: 500, deck_b.id: 500},
    )

    coverage = state.session.coverage_json
    allocations = {
        item["deck_id"]: (item["allocated"], item["eligible"], item["shortfall"])
        for item in coverage["decks"]
    }
    assert allocations[str(deck_a.id)] == (2, 2, 0)
    assert allocations[str(deck_b.id)] == (0, 0, 1)
    assert coverage["allocated"] == 2
    assert coverage["unallocated"] == 8
    assert coverage["effective_target"] == 2


def test_filtered_weighted_branch_weights_use_top_level_ancestors(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _deck(content, user, "Alpha")
    deck_b = _deck(content, user, "Beta")
    child_a = _deck(content, user, "Child", parent_id=deck_a.id)
    _card_in_state(
        context, content, user, deck_a.id, "Alpha card",
        due=NOW + timedelta(days=3), tags=("tagged",),
    )
    _card_in_state(
        context, content, user, child_a.id, "Child card",
        due=NOW + timedelta(days=3), tags=("tagged",),
    )
    _card_in_state(
        context, content, user, deck_b.id, "Beta card",
        due=NOW + timedelta(days=3), tags=("tagged",),
    )

    state = _start(
        sessions,
        user,
        scope=SessionScope(tag="tagged"),
        filtered=True,
        target=2,
        weights={deck_a.id: 500, deck_b.id: 500},
    )

    allocations = {
        item["deck_id"]: item["allocated"]
        for item in state.session.coverage_json["decks"]
    }
    # The child deck belongs to Alpha's branch; one slot per branch.
    assert allocations == {str(deck_a.id): 1, str(deck_b.id): 1}
    assert all(item.item.source_kind == "filtered" for item in state.items)


def test_filtered_weighted_review_bypasses_the_daily_allowance(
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
        reviews_per_day=0,
        new_per_day=0,
    )
    deck = _deck(content, user, "Alpha")
    _card_in_state(
        context, content, user, deck.id, "Future",
        due=NOW + timedelta(days=5),
    )

    state = _start(
        sessions,
        user,
        filtered=True,
        target=1,
        weights={deck.id: 100},
    )
    item = state.next_item
    assert item is not None
    result = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )
    assert result.state is not None
    report = reviews.stats_summary(user)  # type: ignore[arg-type]
    assert report.kind_breakdown.get("filtered") == 1
