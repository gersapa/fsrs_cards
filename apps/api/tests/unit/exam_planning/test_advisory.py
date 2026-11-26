"""Pure next-action selection for the advisory exam mode."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

from fsrs_cards_api.modules.exam_planning.service import _next_action


def _card(*, suspended: bool = False, buried: bool = False) -> SimpleNamespace:
    return SimpleNamespace(
        suspended=suspended,
        buried=buried,
        due_at=datetime(2026, 12, 1, 9, tzinfo=UTC),
    )


def test_picks_the_first_eligible_incomplete_action() -> None:
    actions = [
        {"card_id": "done", "plan_order": 1, "estimated_marginal_gain": 0.3},
        {"card_id": "suspended", "plan_order": 2, "estimated_marginal_gain": 0.2},
        {"card_id": "missing", "plan_order": 3, "estimated_marginal_gain": 0.1},
        {"card_id": "next", "plan_order": 4, "estimated_marginal_gain": 0.05},
    ]
    cards = {
        "done": _card(),
        "suspended": _card(suspended=True),
        "next": _card(),
    }

    assert _next_action(actions, cards, {"done"}) == {
        "card_id": "next",
        "plan_order": 4,
        "estimated_marginal_gain": 0.05,
        "due_at": "2026-12-01T09:00:00+00:00",
    }


def test_returns_none_when_everything_is_completed_or_blocked() -> None:
    actions = [
        {"card_id": "done", "priority": 1, "estimated_marginal_gain": 0.3},
        {"card_id": "buried", "priority": 2, "estimated_marginal_gain": 0.2},
    ]
    cards = {"done": _card(), "buried": _card(buried=True)}

    assert _next_action(actions, cards, {"done"}) is None
