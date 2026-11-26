"""Pytest fixtures for API tests."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from tests.support import sqlite_url, upgrade


@pytest.fixture
def database_url(tmp_path: Path) -> str:
    url = sqlite_url(tmp_path / "library.sqlite")
    upgrade(url)
    return url


@pytest.fixture
def context(database_url: str) -> Iterator[AppContext]:
    app_context = create_app_context(database_url=database_url, environment="test")
    yield app_context
    app_context.dispose()


@pytest.fixture
def client(context: AppContext) -> TestClient:
    return TestClient(create_app(context), raise_server_exceptions=False)
