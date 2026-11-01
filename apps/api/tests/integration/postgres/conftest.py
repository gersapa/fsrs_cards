"""PostgreSQL fixtures; skipped unless TEST_POSTGRES_URL is configured."""

from __future__ import annotations

import os
from collections.abc import Iterator
from dataclasses import dataclass

import pytest
from alembic import command
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from tests.support import alembic_config


@dataclass(frozen=True)
class PgStore:
    url: str
    engine: Engine
    session_factory: sessionmaker[Session]


@pytest.fixture(scope="session")
def pg_url() -> Iterator[str]:
    url = os.environ.get("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("TEST_POSTGRES_URL is not configured")
    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = url
    config = alembic_config(url)
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    try:
        yield url
    finally:
        command.downgrade(config, "base")
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous


@pytest.fixture
def pg_store(pg_url: str) -> Iterator[PgStore]:
    engine = create_db_engine(pg_url)
    try:
        yield PgStore(
            url=pg_url,
            engine=engine,
            session_factory=create_session_factory(engine),
        )
    finally:
        engine.dispose()
