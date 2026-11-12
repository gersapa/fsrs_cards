"""Companion media store bootstrap and storage behavior."""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.clock import SystemClock
from fsrs_core.kernel.ids import UserId
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.media.models import media_meta
from fsrs_cards_api.infrastructure.media.repositories import SqlMediaRepository
from fsrs_cards_api.infrastructure.media.store import (
    MediaStoreError,
    ensure_media_schema,
    read_library_id,
)
from fsrs_cards_api.modules.media.models import MediaFile
from tests.support import PNG_1X1, sqlite_url

LIBRARY_A = UUID("018f0000-0000-7000-8000-0000000000aa")
LIBRARY_B = UUID("018f0000-0000-7000-8000-0000000000bb")


def test_companion_file_is_created_beside_the_library(context: AppContext) -> None:
    path = context.media_store.library_path
    assert path is not None
    assert path.name == "library.media.sqlite"
    assert path.is_file()
    main_path = Path(context.db_engine.url.database or "").expanduser().resolve()
    assert path.parent == main_path.parent
    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
    assert {"media_files", "media_meta", "media_tags"} <= tables
    assert read_library_id(context.db_engine) is not None


def test_ensure_is_idempotent(context: AppContext) -> None:
    library_id = read_library_id(context.db_engine)
    ensure_media_schema(
        context.media_store.engine,
        context.media_store.session_factory,
        context.clock,
        library_id=library_id,
    )


def test_newer_companion_schema_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "media.sqlite"
    engine = create_db_engine(sqlite_url(path))
    factory = create_session_factory(engine)
    clock = SystemClock()
    try:
        ensure_media_schema(engine, factory, clock, library_id=LIBRARY_A)
        with factory() as session:
            session.execute(update(media_meta).values(schema_version=99))
            session.commit()
        with pytest.raises(MediaStoreError, match="schema version"):
            ensure_media_schema(engine, factory, clock, library_id=LIBRARY_A)
    finally:
        engine.dispose()


def test_companion_from_another_library_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "media.sqlite"
    engine = create_db_engine(sqlite_url(path))
    factory = create_session_factory(engine)
    clock = SystemClock()
    try:
        ensure_media_schema(engine, factory, clock, library_id=LIBRARY_A)
        with factory() as session:
            session.execute(update(media_meta).values(library_id=LIBRARY_B))
            session.commit()
        with pytest.raises(MediaStoreError, match="different library"):
            ensure_media_schema(engine, factory, clock, library_id=LIBRARY_A)
    finally:
        engine.dispose()


def _record(user_id: UserId, *, sha: str = "a" * 64) -> MediaFile:
    return MediaFile(
        media_id=uuid4(),
        user_id=user_id,
        sha256=sha,
        mime_type="image/png",
        original_name="pixel.png",
        byte_size=len(PNG_1X1),
        width=1,
        height=1,
        created_at=datetime.now(UTC),
        content=PNG_1X1,
    )


def test_blob_round_trip_and_unique_hash(context: AppContext, user: UserId) -> None:
    with context.media_store.session_factory() as session:
        repository = SqlMediaRepository(session)
        record = _record(user)
        repository.add(record)
        session.commit()
        found = repository.get_content(user, record.media_id)
        assert found is not None
        assert found.content == PNG_1X1
        assert repository.find_by_hash(user, record.sha256) is not None

        with pytest.raises(IntegrityError):
            repository.add(_record(user, sha=record.sha256))
            session.flush()
