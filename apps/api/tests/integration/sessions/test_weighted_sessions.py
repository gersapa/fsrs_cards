"""Weighted session integration over real SQLite scheduling state."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand, NoteView
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import EmptySessionScope, InvalidScope
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _deck_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _new_deck(
    content: ContentService,
    user: object,
    name: str,
    *,
    parent_id: UUID | None = None,
):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=preset_id,
        parent_id=parent_id,
    )


def _note(
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> NoteView:
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
        ),
    )


def _to_review(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = _note(content, user, deck_id, front)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        reviewed = replace(
            card,
            state=State.REVIEW,
            step=None,
            stability=10.0,
            difficulty=5.0,
            due=NOW - timedelta(hours=1),
            last_review=NOW - timedelta(days=10),
            updated_at=NOW,
            reps=5,
            lapses=0,
        )
        uow.cards.save(
            user,  # type: ignore[arg-type]
            reviewed,
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _to_learning(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
) -> UUID:
    note = _note(content, user, deck_id, front)
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        learning = replace(
            card,
            state=State.LEARNING,
            step=0,
            stability=2.0,
            difficulty=5.0,
            due=NOW - timedelta(minutes=1),
            last_review=NOW - timedelta(hours=1),
            updated_at=NOW,
            reps=1,
        )
        uow.cards.save(
            user,  # type: ignore[arg-type]
            learning,
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _start_weighted(
    sessions: SessionService,
    user: object,
    *,
    decks: tuple[UUID, ...],
    target: int,
    weights: dict[UUID, int] | None = None,
    profile_id: UUID | None = None,
    seed: int = 5,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=decks),
            settings=DETERMINISTIC,
            seed=seed,
            mode="weighted",
            target_count=target,
            weights=weights,
            weight_profile_id=profile_id,
        ),
    )


def test_weighted_allocates_by_weights_and_excludes_new(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _new_deck(content, user, "A")
    deck_b = _new_deck(content, user, "B")
    a_cards = {
        _to_review(context, content, user, deck_a.id, f"A{index}")
        for index in range(10)
    }
    b_cards = {
        _to_review(context, content, user, deck_b.id, f"B{index}")
        for index in range(10)
    }
    _note(content, user, deck_a.id, "new card")

    state = _start_weighted(
        sessions,
        user,
        decks=(deck_a.id, deck_b.id),
        target=10,
        weights={deck_a.id: 700, deck_b.id: 300},
    )
    assert state.session.mode == "weighted"
    assert state.session.target_count == 10
    assert state.counts.planned == 10
    assert state.session.coverage_json["allocated"] == 10
    assert state.session.coverage_json["unallocated"] == 0
    assert all(item.item.source_kind == "weighted" for item in state.items)
    selected = {item.card.id for item in state.items}
    assert len(selected & a_cards) == 7
    assert len(selected & b_cards) == 3
    per_deck = {
        item["deck_id"]: item["allocated"]
        for item in state.session.coverage_json["decks"]
    }
    assert per_deck == {str(deck_a.id): 7, str(deck_b.id): 3}


def test_weighted_includes_learning_outside_the_allocation(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _new_deck(content, user, "A")
    for index in range(3):
        _to_review(context, content, user, deck.id, f"R{index}")
    learning_id = _to_learning(context, content, user, deck.id, "L")

    state = _start_weighted(
        sessions,
        user,
        decks=(deck.id,),
        target=2,
        weights={deck.id: 1000},
    )
    assert state.session.coverage_json["learning"] == 1
    assert state.session.coverage_json["weighted"] == 2
    assert state.session.coverage_json["allocated"] == 2
    assert state.counts.planned == 3
    assert learning_id in {item.card.id for item in state.items}
    assert state.items[0].card.id == learning_id


def test_shared_preset_allowance_caps_weighted_selection(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        reviews_per_day=3,
    )
    deck_a = _new_deck(content, user, "A")
    deck_b = _new_deck(content, user, "B")
    for index in range(5):
        _to_review(context, content, user, deck_a.id, f"A{index}")
        _to_review(context, content, user, deck_b.id, f"B{index}")

    state = _start_weighted(
        sessions,
        user,
        decks=(deck_a.id, deck_b.id),
        target=10,
        weights={deck_a.id: 500, deck_b.id: 500},
    )
    coverage = state.session.coverage_json
    assert coverage["effective_target"] == 3
    assert coverage["allocated"] == 3
    assert coverage["unallocated"] == 7
    assert state.counts.planned == 3
    assert sum(item["allocated"] for item in coverage["decks"]) == 3


def test_weighted_validation(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _new_deck(content, user, "A")
    deck_b = _new_deck(content, user, "B")
    child = _new_deck(content, user, "Child", parent_id=deck_a.id)
    _to_review(context, content, user, deck_b.id, "B")

    with pytest.raises(InvalidScope):
        sessions.start_session(
            user,  # type: ignore[arg-type]
            StartSessionCommand(mode="weighted", target_count=5),
        )
    with pytest.raises(InvalidScope):
        _start_weighted(sessions, user, decks=(deck_b.id,), target=0, weights={deck_b.id: 1})
    with pytest.raises(InvalidScope):
        sessions.start_session(
            user,  # type: ignore[arg-type]
            StartSessionCommand(
                mode="weighted",
                target_count=5,
                scope=SessionScope(deck_ids=(deck_b.id,), tag="x"),
                weights={deck_b.id: 100},
            ),
        )
    with pytest.raises(InvalidScope):
        _start_weighted(
            sessions,
            user,
            decks=(deck_a.id, child.id),
            target=5,
            weights={deck_a.id: 100, child.id: 100},
        )
    with pytest.raises(InvalidScope):
        _start_weighted(
            sessions,
            user,
            decks=(deck_b.id,),
            target=5,
            weights={deck_b.id: 0},
        )
    with pytest.raises(InvalidScope):
        _start_weighted(sessions, user, decks=(deck_b.id,), target=5, weights=None)
    with pytest.raises(EmptySessionScope):
        _start_weighted(
            sessions,
            user,
            decks=(deck_a.id,),
            target=5,
            weights={deck_a.id: 100},
        )


def test_weighted_uses_and_overrides_saved_profiles(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck_a = _new_deck(content, user, "A")
    deck_b = _new_deck(content, user, "B")
    for index in range(10):
        _to_review(context, content, user, deck_a.id, f"A{index}")
        _to_review(context, content, user, deck_b.id, f"B{index}")
    profile = content.create_weight_profile(
        user,  # type: ignore[arg-type]
        name="Blueprint",
        weights={deck_a.id: 900, deck_b.id: 100},
    )

    state = _start_weighted(
        sessions,
        user,
        decks=(deck_a.id, deck_b.id),
        target=10,
        profile_id=profile.id,
    )
    assert {
        item["deck_id"]: item["allocated"]
        for item in state.session.coverage_json["decks"]
    } == {str(deck_a.id): 9, str(deck_b.id): 1}

    overridden = _start_weighted(
        sessions,
        user,
        decks=(deck_a.id, deck_b.id),
        target=10,
        profile_id=profile.id,
        weights={deck_a.id: 100, deck_b.id: 900},
    )
    assert {
        item["deck_id"]: item["allocated"]
        for item in overridden.session.coverage_json["decks"]
    } == {str(deck_a.id): 1, str(deck_b.id): 9}


def test_parent_weight_is_inherited_by_selected_child(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    parent = _new_deck(content, user, "Parent")
    child = _new_deck(content, user, "Child", parent_id=parent.id)
    _to_review(context, content, user, child.id, "C")
    profile = content.create_weight_profile(
        user,  # type: ignore[arg-type]
        name="Parent weight",
        weights={parent.id: 500},
    )
    state = _start_weighted(
        sessions,
        user,
        decks=(child.id,),
        target=1,
        profile_id=profile.id,
    )
    assert state.session.coverage_json["decks"][0]["weight_tenths"] == 500
    assert state.session.coverage_json["allocated"] == 1


def test_weighted_review_is_tagged_for_statistics(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    deck = _new_deck(content, user, "A")
    _to_review(context, content, user, deck.id, "Q")
    state = _start_weighted(
        sessions,
        user,
        decks=(deck.id,),
        target=1,
        weights={deck.id: 100},
    )
    item = state.next_item
    assert item is not None
    assert item.item.source_kind == "weighted"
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
    assert report.kind_breakdown.get("weighted") == 1
