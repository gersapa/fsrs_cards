"""Importance-tier resolution precedence."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.content.importance import (
    DEFAULT_IMPORTANCE_LABELS,
    DEFAULT_TIER,
    ImportanceResolution,
    resolve_importance,
    resolve_importances,
    validate_tenths,
    validate_tier,
)
from fsrs_cards_api.modules.content.models import ImportanceLabel


def test_default_labels_match_the_seeded_values() -> None:
    assert [
        (label.tier, label.label, label.value_tenths)
        for label in DEFAULT_IMPORTANCE_LABELS
    ] == [
        (1, "Vital", 90),
        (2, "High-Yield", 50),
        (3, "Testable", 20),
    ]


def test_card_override_wins_over_note_and_deck() -> None:
    resolved = resolve_importance(card_tier=1, note_tier=2, deck_chain_defaults=[3])

    assert resolved == ImportanceResolution(
        tier=1,
        source="card",
        value_tenths=90,
        label="Vital",
    )
    assert resolved.tier_letter == "a"


def test_note_tier_wins_over_deck_and_default() -> None:
    resolved = resolve_importance(card_tier=None, note_tier=2, deck_chain_defaults=[3])

    assert (resolved.tier, resolved.source, resolved.value_tenths) == (2, "note", 50)
    assert resolved.label == "High-Yield"
    assert resolved.tier_letter == "b"


def test_nearest_deck_ancestor_default_wins() -> None:
    # Nearest-first: the card's deck has no default, its parent has tier b.
    resolved = resolve_importance(
        card_tier=None,
        note_tier=None,
        deck_chain_defaults=[None, 2, 1],
    )

    assert (resolved.tier, resolved.source, resolved.value_tenths) == (2, "deck", 50)


def test_default_tier_when_nothing_resolves() -> None:
    resolved = resolve_importance(
        card_tier=None,
        note_tier=None,
        deck_chain_defaults=[None, None],
    )

    assert resolved.tier == DEFAULT_TIER == 3
    assert resolved.source == "default"
    assert resolved.value_tenths == 20
    assert resolved.label == "Testable"


def test_clearing_a_card_override_falls_back_to_the_note() -> None:
    overridden = resolve_importance(card_tier=1, note_tier=3)
    cleared = resolve_importance(card_tier=None, note_tier=3)

    assert overridden.source == "card"
    assert cleared.source == "note"
    assert cleared.tier == 3


def test_clearing_a_note_override_falls_back_to_the_deck() -> None:
    overridden = resolve_importance(
        card_tier=None, note_tier=1, deck_chain_defaults=[2]
    )
    cleared = resolve_importance(
        card_tier=None, note_tier=None, deck_chain_defaults=[2]
    )

    assert (overridden.source, overridden.tier) == ("note", 1)
    assert (cleared.source, cleared.tier) == ("deck", 2)


def test_sibling_cards_inherit_the_note_unless_overridden() -> None:
    resolved = resolve_importances(
        card_tiers=[None, 1, None],
        note_tier=2,
        deck_chain_defaults=[3],
    )

    assert [item.source for item in resolved] == ["note", "card", "note"]
    assert [item.tier for item in resolved] == [2, 1, 2]


def test_custom_labels_supply_values_and_labels() -> None:
    labels = {
        1: ImportanceLabel(1, "Must know", 99),
        2: ImportanceLabel(2, "Should know", 55),
        3: ImportanceLabel(3, "Nice to know", 1),
    }

    resolved = resolve_importance(card_tier=None, note_tier=2, labels=labels)

    assert (resolved.value_tenths, resolved.label) == (55, "Should know")


def test_missing_custom_label_is_rejected() -> None:
    labels = {1: ImportanceLabel(1, "Only tier", 90)}

    with pytest.raises(ValueError, match="no importance label configured"):
        resolve_importance(card_tier=None, note_tier=None, labels=labels)


@pytest.mark.parametrize(
    ("tier", "expected"),
    [("a", 1), ("B", 2), (" c ", 3), (1, 1), (2, 2), (3, 3)],
)
def test_validate_tier_accepts_letters_and_integers(
    tier: int | str,
    expected: int,
) -> None:
    assert validate_tier(tier) == expected


@pytest.mark.parametrize("tier", [0, 4, "d", "", True])
def test_validate_tier_rejects_invalid_values(tier: int | str) -> None:
    with pytest.raises(ValueError):
        validate_tier(tier)


@pytest.mark.parametrize("value", [1, 50, 99])
def test_validate_tenths_accepts_the_valid_range(value: int) -> None:
    assert validate_tenths(value) == value


@pytest.mark.parametrize("value", [0, 100, -1, True])
def test_validate_tenths_rejects_out_of_range_values(value: int) -> None:
    with pytest.raises(ValueError):
        validate_tenths(value)


def test_resolution_rejects_an_unknown_source() -> None:
    with pytest.raises(ValueError, match="unknown importance source"):
        ImportanceResolution(tier=1, source="legacy", value_tenths=90, label="Vital")  # type: ignore[arg-type]
