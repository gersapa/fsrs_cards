"""Session scope JSON: RSD round-trips and older payloads load it absent."""

from __future__ import annotations

from datetime import date

from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.sessions.models import SessionScope, SessionSettings


def test_scope_without_rsd_json_loads_absent() -> None:
    legacy = {
        "schema_version": 1,
        "deck_ids": [],
        "include_subdecks": True,
        "tag": None,
        "group_id": None,
        "card_ids": [],
        "include_new": True,
        "query": "alpha",
    }
    scope = SessionScope.from_json(legacy)
    assert scope.rsd is None
    assert scope.query == "alpha"


def test_settings_accept_the_legacy_priority_order_once() -> None:
    legacy = {"schema_version": 2, "within_category_order": "priority_first"}
    settings = SessionSettings.from_json(legacy)
    assert settings.within_category_order == "importance_first"
    # The stored payload is rewritten with the new key on the next save.
    assert settings.to_json(seed=1)["within_category_order"] == "importance_first"


def test_scope_rsd_round_trips() -> None:
    condition = RsdCondition(
        target_day=date(2026, 12, 1),
        min_fraction=0.4,
        max_fraction=0.9,
        mode="exclude",
    )
    scope = SessionScope(query="alpha", rsd=condition)
    restored = SessionScope.from_json(scope.to_json())
    assert restored.rsd == condition
    card_filter = restored.to_card_filter()
    assert card_filter.rsd == condition
