"""Migration 0062: add and remove the statistics projection rule version."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command
from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from tests.support import alembic_config, sqlite_url, upgrade

PREVIOUS = "0061_statistics_projections"


def _seed(tmp_path: Path) -> str:
    url = sqlite_url(tmp_path / "library.sqlite")
    upgrade(url)
    context = create_app_context(database_url=url, environment="test")
    try:
        # Reaching the API creates the local profile (and its user row).
        assert TestClient(create_app(context)).get("/v1/decks").status_code == 200
    finally:
        context.dispose()
    return url


def _columns(connection: sqlite3.Connection, table: str) -> set[str]:
    return {
        row[1]
        for row in connection.execute(f"pragma table_info({table})")
    }


def test_rule_version_column_round_trips(tmp_path: Path) -> None:
    url = _seed(tmp_path)
    database = tmp_path / "library.sqlite"
    config = alembic_config(url)

    with sqlite3.connect(database) as connection:
        assert "statistics_rule_version" in _columns(connection, "users")
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 60
        assert connection.execute(
            "select statistics_rule_version from users"
        ).fetchall() == [(1,)]

    command.downgrade(config, PREVIOUS)
    with sqlite3.connect(database) as connection:
        assert "statistics_rule_version" not in _columns(connection, "users")
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 59

    command.upgrade(config, "head")
    with sqlite3.connect(database) as connection:
        assert "statistics_rule_version" in _columns(connection, "users")
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 60
