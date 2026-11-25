"""Per-deck daily limits in session planning."""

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
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")
NOW = datetime.now(UTC)


def _default_deck(content: ContentService, user: object) -> UUID:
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


def _note(content: ContentService, user: object, deck_id: UUID, front: str):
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


def _start(
    sessions: SessionService,
    user: object,
    *,
    scope: SessionScope | None = None,
    settings: SessionSettings = DETERMINISTIC,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope or SessionScope(),
            settings=settings,
            seed=42,
        ),
    )


def test_preset_new_limit_applies_per_deck(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=2,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    for index in range(3):
        _note(content, user, deck_a, f"A{index}")
        _note(content, user, deck_b, f"B{index}")

    state = _start(sessions, user)
    assert state.session.coverage_json["new"] == 4
    assert state.counts.planned == 4


def test_deck_override_replaces_the_preset_limit(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=5,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck_a,
        new_per_day=1,
        change_new_per_day=True,
    )
    for index in range(3):
        _note(content, user, deck_a, f"A{index}")
    for index in range(6):
        _note(content, user, deck_b, f"B{index}")

    state = _start(sessions, user)
    assert state.session.coverage_json["new"] == 6
    assert state.counts.planned == 6


def test_today_override_replaces_the_deck_limit(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=5,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck_a,
        new_per_day=1,
        change_new_per_day=True,
    )
    content.set_deck_today_limits(
        user,  # type: ignore[arg-type]
        deck_a,
        new_per_day=0,
        reviews_per_day=None,
    )
    for index in range(3):
        _note(content, user, deck_a, f"A{index}")
    for index in range(6):
        _note(content, user, deck_b, f"B{index}")

    state = _start(sessions, user)
    assert state.session.coverage_json["new"] == 5
    assert state.counts.planned == 5


def test_parent_override_does_not_cap_its_subdeck(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=5,
    )
    parent = _default_deck(content, user)
    child = _new_deck(content, user, "Child", parent_id=parent).id
    content.update_deck(
        user,  # type: ignore[arg-type]
        parent,
        new_per_day=1,
        change_new_per_day=True,
    )
    for index in range(3):
        _note(content, user, parent, f"P{index}")
        _note(content, user, child, f"C{index}")

    state = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(parent,)),
    )
    # The parent gives one card; the child keeps its preset's five-card room.
    assert state.session.coverage_json["new"] == 4
    assert state.counts.planned == 4


def test_session_new_override_is_one_total(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=5,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    for index in range(3):
        _note(content, user, deck_a, f"A{index}")
        _note(content, user, deck_b, f"B{index}")

    state = _start(
        sessions,
        user,
        settings=SessionSettings(randomization_mode="off", new_limit=2),
    )
    assert state.session.coverage_json["new"] == 2
    assert state.counts.planned == 2


def test_stream_queue_applies_per_deck_limits(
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
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    for index in range(3):
        _note(content, user, deck_a, f"A{index}")
        _note(content, user, deck_b, f"B{index}")

    queue = sessions.stream_queue(user, SessionScope())  # type: ignore[arg-type]
    assert queue.counts.new == 2


def test_preset_review_limit_applies_per_deck(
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
        new_per_day=0,
        reviews_per_day=3,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    for index in range(5):
        _to_review(context, content, user, deck_a, f"A{index}")
        _to_review(context, content, user, deck_b, f"B{index}")

    state = _start(sessions, user)
    assert state.session.coverage_json["review"] == 6
    assert state.counts.planned == 6
