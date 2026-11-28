"""Pytest fixtures for API tests."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from tests.support import sqlite_url, upgrade


@pytest.fixture(scope="session")
def migrated_library_template(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """One fully migrated library, copied per test instead of re-migrating."""
    path = tmp_path_factory.mktemp("migrated") / "library.sqlite"
    upgrade(sqlite_url(path))
    return path


@pytest.fixture
def database_url(
    tmp_path: Path,
    migrated_library_template: Path,
) -> str:
    target = tmp_path / "library.sqlite"
    with sqlite3.connect(migrated_library_template) as source:
        with sqlite3.connect(target) as destination:
            source.backup(destination)
    return sqlite_url(target)


@pytest.fixture
def context(database_url: str) -> Iterator[AppContext]:
    app_context = create_app_context(database_url=database_url, environment="test")
    yield app_context
    app_context.dispose()


@pytest.fixture
def client(context: AppContext) -> TestClient:
    return TestClient(create_app(context), raise_server_exceptions=False)
