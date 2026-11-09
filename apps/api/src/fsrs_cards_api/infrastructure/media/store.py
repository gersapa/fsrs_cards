"""Resolve, create, and version-check the companion media store."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from sqlalchemy import Engine, select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import library_meta
from fsrs_cards_api.infrastructure.database.session import create_session_factory

from .models import media_meta, media_metadata

MEDIA_SCHEMA_VERSION = 1
MEDIA_DATABASE_ENV = "MEDIA_DATABASE_URL"


class MediaStoreError(RuntimeError):
    """The companion database cannot be opened or is from another library."""


@dataclass(frozen=True, slots=True)
class MediaStore:
    """The companion database connection and its optional file path."""

    engine: Engine
    session_factory: sessionmaker[Session]
    library_path: Path | None
    owns_engine: bool


def media_library_path_for(main_url: str) -> Path | None:
    """Derive ``<library-stem>.media.sqlite`` from a SQLite main URL."""
    parsed = make_url(main_url)
    if parsed.get_backend_name() != "sqlite":
        return None
    database = parsed.database
    if not database or database == ":memory:":
        return None
    library_path = Path(database).expanduser().resolve()
    return library_path.with_name(f"{library_path.stem}.media.sqlite")


def resolve_media_database_url(main_url: str) -> tuple[str, Path | None]:
    """Return the media database URL and its file path for SQLite stores."""
    override = os.environ.get(MEDIA_DATABASE_ENV)
    if override:
        parsed = make_url(override)
        if parsed.get_backend_name() == "sqlite":
            database = parsed.database
            if database and database != ":memory:":
                return override, Path(database).expanduser().resolve()
        return override, None

    path = media_library_path_for(main_url)
    if path is None:
        return main_url, None
    return f"sqlite+pysqlite:///{path.as_posix()}", path


def read_library_id(engine: Engine) -> UUID | None:
    """Read the main library id, or ``None`` before the library is migrated."""
    try:
        with engine.connect() as connection:
            row = connection.execute(
                select(library_meta.c.library_id).limit(1)
            ).first()
    except (OperationalError, ProgrammingError):
        return None
    return None if row is None else row[0]


def ensure_media_schema(
    engine: Engine,
    session_factory: sessionmaker[Session],
    clock: Clock,
    *,
    library_id: UUID | None,
) -> None:
    """Create the companion tables and enforce its schema/library identity."""
    media_metadata.create_all(engine)
    with session_factory() as session:
        row = session.execute(select(media_meta)).mappings().first()
        if row is None:
            session.execute(
                media_meta.insert().values(
                    id=1,
                    schema_version=MEDIA_SCHEMA_VERSION,
                    library_id=library_id,
                    created_at=clock.now_utc(),
                )
            )
            session.commit()
            return

        version = int(row["schema_version"])
        if version > MEDIA_SCHEMA_VERSION:
            raise MediaStoreError(
                "The media library uses schema version "
                f"{version}; this app supports {MEDIA_SCHEMA_VERSION}."
            )
        stored_library = row["library_id"]
        if (
            library_id is not None
            and stored_library is not None
            and stored_library != library_id
        ):
            raise MediaStoreError(
                "The media library belongs to a different library; "
                "move or remove the companion file before opening this library."
            )
        if stored_library is None and library_id is not None:
            session.execute(
                media_meta.update()
                .where(media_meta.c.id == 1)
                .values(library_id=library_id)
            )
            session.commit()


def build_media_store(
    main_url: str,
    main_engine: Engine,
    main_session_factory: sessionmaker[Session],
    clock: Clock,
    *,
    library_id: UUID | None,
) -> MediaStore:
    """Open (or reuse) the media database and ensure its schema."""
    media_url, path = resolve_media_database_url(main_url)
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
    if media_url == main_url:
        store = MediaStore(
            engine=main_engine,
            session_factory=main_session_factory,
            library_path=path,
            owns_engine=False,
        )
    else:
        engine = create_db_engine(media_url)
        store = MediaStore(
            engine=engine,
            session_factory=create_session_factory(engine),
            library_path=path,
            owns_engine=True,
        )
    ensure_media_schema(
        store.engine,
        store.session_factory,
        clock,
        library_id=library_id,
    )
    return store
