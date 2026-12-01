"""Deterministic synthetic collections."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from revision_planner import CardState

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.runner import _synthetic_setup

OBSERVED = datetime(2026, 11, 30, 12, tzinfo=UTC)


def _config(**overrides: Any) -> dict[str, Any]:
    config = default_config()
    config.update(
        collection_size=24,
        days=2,
        cap=50,
        strategies=["regular_fsrs"],
        scoring_workers=1,
        rollouts=1,
        seed=7,
        exam="2026-12-10T08:30",
    )
    for tier, size in zip(config["tiers"], (4, 8, 12), strict=True):
        tier["size"] = size
        tier["unseen_count"] = 0
    config.update(overrides)
    return normalize_config(config, source="synthetic", observed_at=OBSERVED)


def test_snapshot_is_deterministic() -> None:
    first, first_bundle, first_preset = _synthetic_setup(_config(), lambda _: None, None)
    second, second_bundle, second_preset = _synthetic_setup(_config(), lambda _: None, None)

    assert first.fingerprint() == second.fingerprint()
    assert first_bundle.start == second_bundle.start
    assert first_preset == second_preset
    assert [card.card_id for card in first.cards] == [
        card.card_id for card in second.cards
    ]


def test_snapshot_maps_tiers_and_states() -> None:
    snapshot, bundle, preset = _synthetic_setup(_config(), lambda _: None, None)

    assert len(snapshot.cards) == 24
    assert all(card.state is CardState.REVIEW for card in snapshot.cards)
    assert [card.user_priority for card in snapshot.cards[:4]] == [1, 1, 1, 1]
    assert [card.user_priority for card in snapshot.cards[4:12]] == [2] * 8
    assert [card.user_priority for card in snapshot.cards[12:]] == [3] * 12
    assert preset.desired_retention == 0.8
    assert snapshot.created_at == bundle.start


def test_unseen_cards_are_new() -> None:
    config = _config()
    for tier in config["tiers"]:
        tier["unseen_count"] = 2

    snapshot, _, _ = _synthetic_setup(config, lambda _: None, None)

    new_cards = [card for card in snapshot.cards if card.state is CardState.NEW]
    assert len(new_cards) == 6
    assert all(card.stability is None for card in new_cards)
    assert all(card.due_at is None for card in new_cards)
