"""Scoped simulation card repository tests."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, PresetId, UserId

from fsrs_cards_api.modules.content.models import CardContext
from fsrs_cards_api.modules.simulation.scoped_uow import (
    ScopedSimulationCardRepository,
)

USER = UserId(uuid4())
PRESET = PresetId(uuid4())
NOW = datetime(2026, 1, 1, 9, 0, tzinfo=UTC)


def card(index: int, retention: float | None = None) -> Card:
    return Card(
        id=CardId(UUID(int=index)),
        user_id=USER,
        preset_id=PRESET,
        state=State.NEW,
        step=0,
        stability=None,
        difficulty=None,
        due=NOW + timedelta(days=index),
        last_review=None,
        created_at=NOW + timedelta(seconds=index),
        updated_at=NOW + timedelta(seconds=index),
        retention_override=retention,
    )


class FakeCards:
    def __init__(self, cards: Sequence[Card]) -> None:
        self._cards = sorted(cards, key=lambda item: (item.created_at, item.id))
        self.new_limits: list[int] = []

    def list_new_cards(
        self,
        user_id: UserId,
        *,
        preset_id: PresetId | None = None,
        limit: int,
        after: tuple[datetime, CardId] | None = None,
    ) -> Sequence[Card]:
        self.new_limits.append(limit)
        ordered = self._cards
        if after is not None:
            ordered = [
                item
                for item in ordered
                if (item.created_at, item.id) > after
            ]
        return ordered[:limit]

    def list_due_cards(self, *args: object, **kwargs: object) -> Sequence[Card]:
        return ()

    def get(self, user_id: UserId, card_id: CardId) -> Card | None:
        return None

    def add(self, user_id: UserId, card: Card) -> None:
        raise AssertionError("read-only")

    def save(self, *args: object, **kwargs: object) -> Card:
        raise AssertionError("read-only")

    def count_due_cards(self, *args: object, **kwargs: object) -> int:
        return 0

    def count_due_between(self, *args: object, **kwargs: object) -> int:
        return 0

    def count_new_cards(self, *args: object, **kwargs: object) -> int:
        return 0

    def delete(self, *args: object, **kwargs: object) -> None:
        raise AssertionError("read-only")


class FakeContent:
    def __init__(self, contexts: dict[CardId, CardContext]) -> None:
        self._contexts = contexts

    def card_contexts_in(
        self,
        uow: object,
        user_id: UserId,
        card_ids: Sequence[CardId],
    ) -> dict[CardId, CardContext]:
        return {
            card_id: self._contexts[card_id]
            for card_id in card_ids
            if card_id in self._contexts
        }


def repository(
    cards: Sequence[Card],
    allowed: Collection[CardId],
    contexts: dict[CardId, CardContext] | None = None,
) -> tuple[ScopedSimulationCardRepository, FakeCards]:
    inner = FakeCards(cards)
    repo = ScopedSimulationCardRepository(
        inner,  # type: ignore[arg-type]
        set(allowed),
        FakeContent(contexts or {}),  # type: ignore[arg-type]
        object(),  # type: ignore[arg-type]
        USER,
    )
    return repo, inner


def test_filters_across_base_pages_and_stops_at_limit() -> None:
    cards = [card(index) for index in range(1, 7)]
    repo, inner = repository(cards, {cards[1].id, cards[4].id})

    result = repo.list_new_cards(USER, limit=2)

    assert [item.id for item in result] == [cards[1].id, cards[4].id]
    assert inner.new_limits == [2, 1, 1, 1]


def test_returns_a_short_page_only_when_the_base_is_exhausted() -> None:
    cards = [card(index) for index in range(1, 4)]
    repo, _inner = repository(cards, {cards[1].id})

    result = repo.list_new_cards(USER, limit=2)

    assert [item.id for item in result] == [cards[1].id]


def test_projects_the_nearest_deck_retention_override() -> None:
    base = card(1)
    own = card(2, retention=0.9)
    contexts = {
        base.id: CardContext(
            card_id=base.id, deck_id=uuid4(), deck_retention_override=0.85
        ),
        own.id: CardContext(
            card_id=own.id, deck_id=uuid4(), deck_retention_override=0.8
        ),
    }
    repo, _inner = repository([base, own], {base.id, own.id}, contexts)

    result = repo.list_new_cards(USER, limit=2)

    projected = {item.id: item.retention_override for item in result}
    assert projected[base.id] == 0.85
    assert projected[own.id] == 0.9


def test_refuses_writes() -> None:
    repo, _inner = repository([card(1)], {card(1).id})

    with pytest.raises(RuntimeError):
        repo.save(USER, card(1), expected_version=0)
    with pytest.raises(RuntimeError):
        repo.add(USER, card(1))
    with pytest.raises(RuntimeError):
        repo.delete(USER, card(1).id, expected_version=0)
