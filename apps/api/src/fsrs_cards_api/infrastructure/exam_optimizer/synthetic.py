"""Deterministic synthetic collections for the Revision Simulator.

Ported from FSRS2000's ``simulator/revision_simulation.py`` and
``simulator/simulation_fixture.py``. The generator is read-only and uses the
profile-independent FSRS-6 defaults; it exists so the pane can run without a
real library and so its shipped defaults match FSRS2000 exactly.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from random import Random
from uuid import UUID

from revision_planner import (
    CardMemoryState,
    CardState,
    ExamScenario,
    MemorySnapshot,
    NewCardPolicy,
    PresetConfig,
    Rating,
)
from revision_planner.fsrs_adapter import default_fsrs6_preset
from revision_planner.synthetic import interval_ratio

Report = Callable[[str], None]
Progress = Callable[[str, int, int, int, int], None]


class GoodGrades:
    """Deterministic controlled-test grade model: every attempt is Good."""

    model_id = "fixture-good"
    model_version = "1"

    def probabilities(
        self,
        card: CardMemoryState,
        at: datetime,
        preset: PresetConfig,
        memory_model: object,
        previous_rating: Rating | None = None,
    ) -> dict[Rating, float]:
        del card, at, preset, memory_model, previous_rating
        return {rating: float(rating == Rating.GOOD) for rating in Rating}


def fixture() -> tuple[MemorySnapshot, ExamScenario]:
    """The small template snapshot the synthetic generator copies from."""
    start = datetime(2026, 10, 1, 4, tzinfo=UTC)
    preset = default_fsrs6_preset(str(UUID(int=90)), desired_retention=0.9)
    cards = tuple(
        CardMemoryState(
            str(UUID(int=index)),
            preset.preset_id,
            CardState.REVIEW,
            start - timedelta(days=100),
            stability=8,
            difficulty=5,
            last_review_at=start - timedelta(days=6),
            due_at=start,
            user_priority=(index - 1) // 8 + 1,
            reps=3,
        )
        for index in range(1, 25)
    )
    snapshot = MemorySnapshot(
        "synthetic-template", str(UUID(int=91)), start, cards, {preset.preset_id: preset}
    )
    scenario = ExamScenario(
        "synthetic-template",
        start + timedelta(days=7),
        start,
        "UTC",
        new_card_policy=NewCardPolicy("none", 0),
        blackout_dates=((start + timedelta(days=6)).date(),),
        daily_attempt_cap=8,
        daily_time_cap_seconds=1800,
    )
    return snapshot, scenario


@dataclass(frozen=True)
class _SyntheticCollection:
    studied_key: tuple[object, ...]
    unseen_counts: tuple[int, ...]
    studied_cards: tuple[CardMemoryState, ...]
    snapshot: MemorySnapshot


_last_collection: _SyntheticCollection | None = None


def _as_int(value: object, name: str) -> int:
    if not isinstance(value, int) or isinstance(value, bool):
        raise ValueError(f"{name} must be a whole number.")
    return value


def _as_float(value: object, name: str) -> float:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ValueError(f"{name} must be a number.")
    return float(value)


def _tier_values(tiers: Sequence[Mapping[str, object]]) -> tuple[tuple[int, float, float], ...]:
    return tuple(
        (
            _as_int(tier["size"], "tier size"),
            _as_float(tier["stability"], "tier stability"),
            _as_float(tier["difficulty"], "tier difficulty"),
        )
        for tier in tiers
    )


def synthetic_snapshot(
    template: MemorySnapshot,
    start: datetime,
    zone: str,
    seed: int,
    preset: PresetConfig,
    tiers: Sequence[Mapping[str, object]],
    report: Report,
    progress: Progress | None,
) -> MemorySnapshot:
    """Build (or reuse) the synthetic card collection for one request."""
    global _last_collection
    studied_tiers = _tier_values(tiers)
    studied_key = (
        start,
        zone,
        seed,
        preset.desired_retention,
        preset.parameters[20],
        preset.maximum_interval_days,
        studied_tiers,
    )
    unseen_counts = tuple(
        _as_int(tier["unseen_count"], "tier unseen count") for tier in tiers
    )
    presets = {preset.preset_id: preset}
    cached = _last_collection
    same_studied = cached is not None and cached.studied_key == studied_key

    if cached is not None and same_studied and cached.unseen_counts == unseen_counts:
        report("Reusing the starting card collection")
        if cached.snapshot.presets == presets:
            return cached.snapshot
        snapshot = replace(cached.snapshot, presets=presets)
        _last_collection = replace(cached, snapshot=snapshot)
        return snapshot

    reference = template.cards[0]
    created_at = start - timedelta(days=500)
    collection_size = sum(size for size, _, _ in studied_tiers) + sum(unseen_counts)
    if cached is not None and same_studied:
        phase = "Reusing studied cards and updating the unseen pool"
        report(phase)
        studied_cards = cached.studied_cards
        if progress is not None:
            progress(phase, len(studied_cards), collection_size, 0, 0)
    else:
        phase = "Building the card snapshot"
        report(phase)
        rng = Random(seed)
        prior_ratio = interval_ratio(preset.desired_retention, preset.parameters[20])
        cards: list[CardMemoryState] = []
        for tier, (studied, stability, difficulty) in enumerate(studied_tiers, 1):
            if progress is not None:
                progress(phase, len(cards), collection_size, 0, 0)
            for _ in range(studied):
                card_stability = stability * rng.uniform(0.55, 1.45)
                card_difficulty = max(1.0, min(10.0, difficulty + rng.uniform(-1, 1)))
                interval = max(
                    1,
                    round(
                        min(
                            preset.maximum_interval_days,
                            card_stability * prior_ratio,
                        )
                    ),
                )
                last = start - timedelta(days=rng.randrange(interval))
                cards.append(
                    replace(
                        reference,
                        card_id=str(UUID(int=len(cards) + 1000)),
                        user_priority=tier,
                        created_at=min(created_at, last - timedelta(days=1)),
                        deck_id=str(UUID(int=200 + len(cards) % 2)),
                        stability=card_stability,
                        difficulty=card_difficulty,
                        last_review_at=last,
                        due_at=last + timedelta(days=interval),
                    )
                )
                if progress is not None and (
                    len(cards) % 5000 == 0 or len(cards) == collection_size
                ):
                    progress(phase, len(cards), collection_size, 0, 0)
        studied_cards = tuple(cards)

    cards = list(studied_cards)
    for tier, unseen in enumerate(unseen_counts, 1):
        for _ in range(unseen):
            cards.append(
                replace(
                    reference,
                    card_id=str(UUID(int=len(cards) + 1000)),
                    user_priority=tier,
                    created_at=created_at,
                    deck_id=str(UUID(int=200 + len(cards) % 2)),
                    state=CardState.NEW,
                    step=0,
                    stability=None,
                    difficulty=None,
                    last_review_at=None,
                    due_at=None,
                    reps=0,
                )
            )
            if progress is not None and (
                len(cards) % 5000 == 0 or len(cards) == collection_size
            ):
                progress(phase, len(cards), collection_size, 0, 0)
    snapshot = replace(template, created_at=start, cards=tuple(cards), presets=presets)
    _last_collection = _SyntheticCollection(
        studied_key, unseen_counts, studied_cards, snapshot
    )
    return snapshot


__all__ = ["GoodGrades", "fixture", "synthetic_snapshot"]
