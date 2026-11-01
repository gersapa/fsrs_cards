"""Fixtures for the SQLite fsrs-core store tests."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.fsrs_adapter.harness import SqlStoreHarness
from tests.support import sqlite_url, upgrade


@dataclass(frozen=True)
class StoreFixture:
    path: Path
    url: str
    engine: Engine
    session_factory: sessionmaker[Session]


@pytest.fixture
def store(tmp_path: Path) -> Iterator[StoreFixture]:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    engine = create_db_engine(url)
    try:
        yield StoreFixture(
            path=path,
            url=url,
            engine=engine,
            session_factory=create_session_factory(engine),
        )
    finally:
        engine.dispose()


@pytest.fixture
def harness(store: StoreFixture) -> SqlStoreHarness:
    return SqlStoreHarness(store.session_factory)
