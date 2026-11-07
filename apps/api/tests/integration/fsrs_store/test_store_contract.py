"""Run the reusable fsrs-full store contract against the SQLite adapter."""

from __future__ import annotations

from fsrs_core.testing.contracts import run_store_contract

from fsrs_cards_api.infrastructure.fsrs_adapter.harness import SqlStoreHarness


def test_store_contract(harness: SqlStoreHarness) -> None:
    run_store_contract(harness)
