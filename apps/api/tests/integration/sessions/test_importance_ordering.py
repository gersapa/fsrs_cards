"""Importance ordering: branch composition, scope rules, and label edits."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    ImportanceLabel,
)
from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)
DUE = NOW - timedelta(days=1)
DETERMINISTIC = SessionSettings(randomization_mode="off")


def _preset_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].preset_id  # type: ignore[arg-type]


def _deck(
    content: ContentService,
    user: object,
    name: str,
    *,
    parent_id: UUID | None = None,
):
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=_preset_id(content, user),
        parent_id=parent_id,
    )


def _card(
    context: AppContext,
    content: ContentService,
    user: object,
    deck_id: UUID,
    front: str,
    *,
    tier: int = 3,
) -> UUID:
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "A"},
            importance_tier=tier,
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
                state=State.REVIEW,
                step=None,
                stability=10.0,
                difficulty=5.0,
                due=DUE,
                last_review=NOW - timedelta(days=10),
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return card_id


def _start(
    sessions: SessionService,
    user: object,
    scope: SessionScope,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope,
            settings=DETERMINISTIC,
            seed=7,
        ),
    )


def _ordered_cards(state: SessionState) -> list[UUID]:
    return [item.card.id for item in state.items]  # type: ignore[misc]


def test_single_deck_branch_importance_composes_with_value(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    root = _deck(content, user, "Root")
    alpha = _deck(content, user, "Alpha", parent_id=root.id)
    beta = _deck(content, user, "Beta", parent_id=root.id)
    alpha_card = _card(context, content, user, alpha.id, "Alpha card")
    beta_card = _card(context, content, user, beta.id, "Beta card")

    # With equal values the no-branch order is by card id. Give the deck of the
    # id-later card the branch that must move it first.
    if str(alpha_card) > str(beta_card):
        later, later_deck = alpha_card, alpha
        earlier_deck = beta
    else:
        later, later_deck = beta_card, beta
        earlier_deck = alpha
    content.update_deck(
        user,  # type: ignore[arg-type]
        later_deck.id,
        branch_importance_tenths=90,
    )
    content.update_deck(
        user,  # type: ignore[arg-type]
        earlier_deck.id,
        branch_importance_tenths=10,
    )

    state = _start(sessions, user, SessionScope(deck_ids=(root.id,)))

    ordered = _ordered_cards(state)
    assert ordered[0] == later
    assert set(ordered) == {alpha_card, beta_card}
    # The exposed value stays the resolved label value, not the branch product.
    assert all(item.importance_value == 20 for item in state.items)
    assert all(item.importance_tier == 3 for item in state.items)


def test_multi_deck_scope_ignores_branch_importance(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    root = _deck(content, user, "Root")
    alpha = _deck(content, user, "Alpha", parent_id=root.id)
    beta = _deck(content, user, "Beta", parent_id=root.id)
    alpha_card = _card(context, content, user, alpha.id, "Alpha card")
    beta_card = _card(context, content, user, beta.id, "Beta card")

    if str(alpha_card) > str(beta_card):
        later, later_deck = alpha_card, alpha
        first, earlier_deck = beta_card, beta
    else:
        later, later_deck = beta_card, beta
        first, earlier_deck = alpha_card, alpha
    content.update_deck(
        user,  # type: ignore[arg-type]
        later_deck.id,
        branch_importance_tenths=90,
    )
    content.update_deck(
        user,  # type: ignore[arg-type]
        earlier_deck.id,
        branch_importance_tenths=10,
    )

    # A multi-deck scope uses the card value alone, so the id-lower card keeps
    # its place even though the other branch is far more important.
    state = _start(
        sessions,
        user,
        SessionScope(deck_ids=(alpha.id, beta.id)),
    )

    assert _ordered_cards(state) == [first, later]


def test_deck_with_rsd_scope_ignores_branch_importance(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    root = _deck(content, user, "Root")
    alpha = _deck(content, user, "Alpha", parent_id=root.id)
    beta = _deck(content, user, "Beta", parent_id=root.id)
    alpha_card = _card(context, content, user, alpha.id, "Alpha card")
    beta_card = _card(context, content, user, beta.id, "Beta card")

    if str(alpha_card) > str(beta_card):
        later, later_deck = alpha_card, alpha
        first, earlier_deck = beta_card, beta
    else:
        later, later_deck = beta_card, beta
        first, earlier_deck = alpha_card, alpha
    content.update_deck(
        user,  # type: ignore[arg-type]
        later_deck.id,
        branch_importance_tenths=90,
    )
    content.update_deck(
        user,  # type: ignore[arg-type]
        earlier_deck.id,
        branch_importance_tenths=10,
    )

    # RSD makes this a filtered scope, so branch importance does not compose.
    state = _start(
        sessions,
        user,
        SessionScope(
            deck_ids=(root.id,),
            rsd=RsdCondition(
                target_day=NOW.date(),
                min_fraction=0.0,
                max_fraction=1.0,
            ),
        ),
    )

    assert _ordered_cards(state) == [first, later]


def test_label_edits_reorder_composed_branch_values(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    root = _deck(content, user, "Root")
    alpha = _deck(content, user, "Alpha", parent_id=root.id)
    beta = _deck(content, user, "Beta", parent_id=root.id)
    vital_card = _card(context, content, user, alpha.id, "Vital", tier=1)
    testable_card = _card(context, content, user, beta.id, "Testable", tier=3)

    # Vital (9.0 × 0.5) outranks Testable (2.0 × 1.0).
    content.update_deck(
        user,  # type: ignore[arg-type]
        alpha.id,
        branch_importance_tenths=25,
    )
    content.update_deck(
        user,  # type: ignore[arg-type]
        beta.id,
        branch_importance_tenths=50,
    )
    first = _start(sessions, user, SessionScope(deck_ids=(root.id,)))
    assert _ordered_cards(first)[0] == vital_card

    # Values remain ordered a > b > c, but the much higher c value now beats
    # the a value once the branch multiplier is applied.
    content.save_importance_labels(
        user,  # type: ignore[arg-type]
        (
            ImportanceLabel(1, "Vital", 99),
            ImportanceLabel(2, "High-Yield", 98),
            ImportanceLabel(3, "Testable", 97),
        ),
    )
    second = _start(sessions, user, SessionScope(deck_ids=(root.id,)))
    assert _ordered_cards(second)[0] == testable_card
    assert {item.card.id for item in second.items} == {vital_card, testable_card}


def test_label_save_invalidates_the_cached_session_state(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "Deck")
    card_id = _card(context, content, user, deck.id, "Card", tier=1)
    state = _start(sessions, user, SessionScope(deck_ids=(deck.id,)))
    cached = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert cached.items[0].importance_value == 90

    content.save_importance_labels(
        user,  # type: ignore[arg-type]
        (
            ImportanceLabel(1, "Vital", 95),
            ImportanceLabel(2, "High-Yield", 50),
            ImportanceLabel(3, "Testable", 20),
        ),
    )

    refreshed = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert refreshed.items[0].importance_value == 95
    assert refreshed.items[0].importance_tier == 1
    assert card_id == refreshed.items[0].card.id


def test_planning_importance_never_writes_scheduling_fields(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    deck = _deck(content, user, "Deck")
    card_id = _card(context, content, user, deck.id, "Card")

    def snapshot() -> tuple[object, ...]:
        with context.uow_factory() as uow:
            card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
            assert card is not None
            return (
                card.due,
                card.state,
                card.step,
                card.stability,
                card.difficulty,
                card.reps,
                card.lapses,
                card.last_review,
                card.version,
            )

    before = snapshot()
    state = _start(sessions, user, SessionScope(deck_ids=(deck.id,)))
    assert _ordered_cards(state) == [card_id]
    content.set_card_importance(user, card_id, 1)  # type: ignore[arg-type]
    content.save_importance_labels(
        user,  # type: ignore[arg-type]
        (
            ImportanceLabel(1, "Vital", 95),
            ImportanceLabel(2, "High-Yield", 50),
            ImportanceLabel(3, "Testable", 20),
        ),
    )
    _start(sessions, user, SessionScope(deck_ids=(deck.id,)))

    assert snapshot() == before
