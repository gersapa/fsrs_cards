"""Paired, full-attendance card traces for the Revision Simulator.

Ported from FSRS2000's ``simulator/revision_card_comparison.py``. The traces
use the planner's private rollout hooks because the library exposes no public
per-strategy trace surface; keep this coupling inside the adapter.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from datetime import timedelta
from random import Random
from statistics import mean
from typing import Any

from revision_planner import FULLY_OPTIMIZED, REGULAR_FSRS
from revision_planner.objective import terminal_recall

SAMPLE_PER_TIER = 20
COMPARED_STRATEGIES = (REGULAR_FSRS, FULLY_OPTIMIZED)


class CardComparison:
    def __init__(self, planner: Any, seed: int) -> None:
        self.scheduler = planner.scheduler
        self.start = planner.scenario.plan_start_at
        self.exam = planner.scenario.exam_at
        pools: dict[int, list[Any]] = {tier: [] for tier in (1, 2, 3)}
        for card_id, card in planner.cards.items():
            if card_id in self.scheduler.existing_ids:
                pools[self.scheduler.tiers[card_id]].append(card)
        self.cards = {
            card.card_id: card
            for tier, pool in pools.items()
            for card in Random(f"card-comparison:{seed}:{tier}").sample(
                pool, min(SAMPLE_PER_TIER, len(pool))
            )
        }
        self.seed = seed

    def recall(self, card: Any, at: Any) -> float:
        return float(
            terminal_recall(
                card,
                at,
                self.scheduler.snapshot.presets[card.preset_id],
                self.scheduler.memory,
            )
        )

    def strategy(self) -> StrategyTrace:
        return StrategyTrace(self)

    def result(
        self, regular: StrategyTrace, optimized: StrategyTrace, results: dict[str, Any]
    ) -> dict[str, Any]:
        strategies = dict(zip(COMPARED_STRATEGIES, (regular, optimized), strict=True))
        cards = [
            {
                "id": card_id,
                "tier": self.scheduler.tiers[card_id],
                "starting_recall": self.recall(card, self.start),
                "stability_days": card.stability,
                "difficulty": card.difficulty,
                "original_due": card.due_at.isoformat() if card.due_at else None,
                "strategies": {
                    name: trace.card_result(card_id)
                    for name, trace in strategies.items()
                },
            }
            for card_id, card in self.cards.items()
        ]
        tiers = []
        for index in range(3):
            summaries: dict[str, Any] = {}
            for name, trace in strategies.items():
                full = next(
                    forecast
                    for forecast in results[name]["forecasts"]
                    if forecast["pattern"] == "full"
                )
                cohort = full["tiers"][index]["existing"]
                summaries[name] = {
                    "cards": cohort["cards"],
                    "expected_recalls": cohort["expected_recalls"],
                    "attempts": mean(
                        run[index + 1] for run in trace.tier_attempts
                    ),
                }
            tiers.append(summaries)
        return {
            "sample_seed": self.seed,
            "example_seed": regular.first_seed,
            "rollouts": len(regular.tier_attempts),
            "start": self.start.isoformat(),
            "exam": self.exam.isoformat(),
            "cards": cards,
            "tiers": tiers,
        }

    def timeline(
        self, initial: Any, events: Iterable[tuple[Any, Any, Any]]
    ) -> dict[str, Any]:
        points: list[list[Any]] = []
        attempts: list[dict[str, Any]] = []
        card, cursor = initial, self.start
        for attempt, grade, updated in events:
            while cursor < attempt.at:
                points.append([cursor.isoformat(), self.recall(card, cursor)])
                cursor += timedelta(days=1)
            before = self.recall(card, attempt.at)
            after = self.recall(updated, attempt.at)
            at = attempt.at.isoformat()
            points.extend(([at, before], [at, after]))
            attempts.append(
                {
                    "at": at,
                    "rating": grade.name.title(),
                    "state": attempt.state.name.lower(),
                    "before": before,
                    "after": after,
                }
            )
            card = updated
        while cursor < self.exam:
            points.append([cursor.isoformat(), self.recall(card, cursor)])
            cursor += timedelta(days=1)
        points.append([self.exam.isoformat(), self.recall(card, self.exam)])
        return {"points": points, "attempts": attempts}


class StrategyTrace:
    def __init__(self, comparison: CardComparison) -> None:
        self.comparison = comparison
        self.first_seed: int | None = None
        self.tier_attempts: list[Counter[int]] = []
        self.samples: defaultdict[str, list[tuple[float, float, float]]] = defaultdict(list)
        self.timelines: dict[str, dict[str, Any]] = {}

    def rollout(self, seed: int) -> RolloutTrace:
        if self.first_seed is None:
            self.first_seed = seed
        return RolloutTrace(self, seed == self.first_seed)

    def card_result(self, card_id: str) -> dict[str, Any]:
        recall, attempts, gap = zip(*self.samples[card_id], strict=True)
        return {
            "recall": mean(recall),
            "attempts": mean(attempts),
            "days_since_review": mean(gap),
            "timeline": self.timelines[card_id],
        }


class RolloutTrace:
    def __init__(self, strategy: StrategyTrace, first: bool) -> None:
        self.strategy = strategy
        self.comparison = strategy.comparison
        self.first = first
        self.events: defaultdict[str, list[tuple[Any, Any, Any]]] = defaultdict(list)
        self.attempts: Counter[str] = Counter()
        self.tier_attempts: Counter[int] = Counter()

    def record(self, attempt: Any, grade: Any, card: Any) -> None:
        if attempt.card_id in self.comparison.scheduler.existing_ids:
            self.tier_attempts[attempt.tier] += 1
        if attempt.card_id in self.comparison.cards:
            self.attempts[attempt.card_id] += 1
            if self.first:
                self.events[attempt.card_id].append((attempt, grade, card))

    def finish(self, final_cards: dict[str, Any]) -> None:
        comparison = self.comparison
        self.strategy.tier_attempts.append(self.tier_attempts)
        for card_id, initial in comparison.cards.items():
            card = final_cards[card_id]
            gap = (
                comparison.exam.timestamp() - card.last_review_at.timestamp()
            ) / 86400
            self.strategy.samples[card_id].append(
                (
                    comparison.recall(card, comparison.exam),
                    self.attempts[card_id],
                    gap,
                )
            )
            if self.first:
                self.strategy.timelines[card_id] = comparison.timeline(
                    initial, self.events[card_id]
                )


__all__ = [
    "COMPARED_STRATEGIES",
    "SAMPLE_PER_TIER",
    "CardComparison",
    "RolloutTrace",
    "StrategyTrace",
]
