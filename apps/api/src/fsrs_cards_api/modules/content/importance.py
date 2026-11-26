"""Importance-tier resolution.

Importance is ordering/allocation metadata only: it never changes due dates,
intervals, retention, daily limits, review logs, or FSRS parameters.

Resolution precedence is explicit card tier > explicit note tier > the nearest
deck/subdeck default tier > tier c (3). Tiers are stored as integers 1-3; the
API exchanges the letters ``a``/``b``/``c``. The numeric ordering value and
label come from the user's global ``importance_labels`` rows.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from .models import ImportanceLabel

Tier = Literal["a", "b", "c"]
ImportanceSource = Literal["card", "note", "deck", "default"]

TIER_TO_INT: dict[Tier, int] = {"a": 1, "b": 2, "c": 3}
INT_TO_TIER: dict[int, Tier] = {1: "a", 2: "b", 3: "c"}

# Tier c: the neutral fallback when nothing else resolves.
DEFAULT_TIER = 3

DEFAULT_IMPORTANCE_LABELS: tuple[ImportanceLabel, ...] = (
    ImportanceLabel(1, "Vital", 90),
    ImportanceLabel(2, "High-Yield", 50),
    ImportanceLabel(3, "Testable", 20),
)

_DEFAULT_LABELS_BY_TIER: dict[int, ImportanceLabel] = {
    label.tier: label for label in DEFAULT_IMPORTANCE_LABELS
}


def validate_tier(tier: int | str) -> int:
    """Return the stored 1-3 tier for a letter or integer tier.

    Letters are accepted case-insensitively so the API and import formats can
    share this validator.
    """
    if isinstance(tier, str):
        key = tier.strip().lower()
        if key in TIER_TO_INT:
            return TIER_TO_INT[key]
        raise ValueError(f"importance tier must be a, b, or c, got {tier!r}")
    if isinstance(tier, bool) or not isinstance(tier, int):
        raise ValueError(f"importance tier must be an integer or letter, got {tier!r}")
    if not 1 <= tier <= 3:
        raise ValueError(f"importance tier must be between 1 and 3, got {tier}")
    return tier


def validate_tenths(value: int) -> int:
    """Return ``value`` when it is a valid ordering value in tenths (1-99)."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"importance value must be an integer, got {value!r}")
    if not 1 <= value <= 99:
        raise ValueError(
            f"importance value must be between 1 and 99 tenths, got {value}"
        )
    return value


@dataclass(frozen=True, slots=True)
class ImportanceResolution:
    """A card's resolved importance plus where it came from."""

    tier: int
    source: ImportanceSource
    value_tenths: int
    label: str

    def __post_init__(self) -> None:
        validate_tier(self.tier)
        validate_tenths(self.value_tenths)
        if self.source not in ("card", "note", "deck", "default"):
            raise ValueError(f"unknown importance source: {self.source!r}")

    @property
    def tier_letter(self) -> Tier:
        return INT_TO_TIER[self.tier]


def _label_for(
    tier: int,
    labels: Mapping[int, ImportanceLabel] | None,
) -> ImportanceLabel:
    mapping = _DEFAULT_LABELS_BY_TIER if labels is None else labels
    try:
        return mapping[tier]
    except KeyError as error:
        raise ValueError(f"no importance label configured for tier {tier}") from error


def resolve_importance(
    card_tier: int | None,
    note_tier: int | None,
    deck_chain_defaults: Sequence[int | None] = (),
    *,
    labels: Mapping[int, ImportanceLabel] | None = None,
) -> ImportanceResolution:
    """Resolve one card's importance.

    ``deck_chain_defaults`` is ordered nearest-first (the card's own deck, then
    each ancestor), matching ``DeckRepository.list_ancestors``.
    """
    if card_tier is not None:
        tier = validate_tier(card_tier)
        source: ImportanceSource = "card"
    elif note_tier is not None:
        tier = validate_tier(note_tier)
        source = "note"
    else:
        tier = DEFAULT_TIER
        source = "default"
        for default_tier in deck_chain_defaults:
            if default_tier is not None:
                tier = validate_tier(default_tier)
                source = "deck"
                break

    label = _label_for(tier, labels)
    return ImportanceResolution(
        tier=tier,
        source=source,
        value_tenths=label.value_tenths,
        label=label.label,
    )


def resolve_importances(
    card_tiers: Sequence[int | None],
    note_tier: int | None,
    deck_chain_defaults: Sequence[int | None] = (),
    *,
    labels: Mapping[int, ImportanceLabel] | None = None,
) -> tuple[ImportanceResolution, ...]:
    """Resolve the sibling cards of one note, preserving input order.

    All siblings share the note tier and deck chain; each may carry its own
    card override, which always wins.
    """
    return tuple(
        resolve_importance(
            card_tier,
            note_tier,
            deck_chain_defaults,
            labels=labels,
        )
        for card_tier in card_tiers
    )
