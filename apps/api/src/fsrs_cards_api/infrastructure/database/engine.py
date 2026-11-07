"""Engine construction for SQLite now and PostgreSQL later.

SQLite engines use ``BEGIN IMMEDIATE`` for every transaction. The application's
write paths read-then-write (daily-slot claims, compare-and-set updates), so
taking the write lock at transaction start is what makes those sequences race
free. Read-only transactions pay a small lock cost; v1 is a single-user local
library and correctness wins.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.pool import NullPool

from fsrs_cards_api.shared.generation import install_generation_listener


def _sqlite_pragmas(dbapi_connection: Any) -> None:
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        # Search matching is folded in the stored text, or deliberately exact
        # when Match case is on; SQLite's default ASCII-insensitive LIKE would
        # make the case-sensitive path wrong.
        cursor.execute("PRAGMA case_sensitive_like=ON")
    finally:
        cursor.close()


def _sqlite_connect(dbapi_connection: Any, _record: Any) -> None:
    # With isolation_level=None the driver does not start transactions
    # implicitly; SQLAlchemy's ``begin`` event below starts them explicitly.
    dbapi_connection.isolation_level = None
    _sqlite_pragmas(dbapi_connection)


def _sqlite_begin_immediate(connection: Connection) -> None:
    connection.exec_driver_sql("BEGIN IMMEDIATE")


def create_db_engine(url: str, *, null_pool: bool = False) -> Engine:
    """Create a database engine.

    SQLite connections receive the pragmas the application relies on and start
    every transaction with ``BEGIN IMMEDIATE``. A future PostgreSQL URL keeps the
    same function and uses UTC sessions.
    """
    parsed = make_url(url)
    kwargs: dict[str, Any] = {}
    if null_pool:
        kwargs["poolclass"] = NullPool
    if parsed.get_backend_name() == "sqlite":
        kwargs["connect_args"] = {
            "check_same_thread": False,
            "isolation_level": None,
        }
        engine = create_engine(url, **kwargs)
        event.listen(engine, "connect", _sqlite_connect)
        event.listen(engine, "begin", _sqlite_begin_immediate)
        install_generation_listener(engine)
        return engine

    kwargs["connect_args"] = {"options": "-c timezone=utc"}
    engine = create_engine(url, **kwargs)
    install_generation_listener(engine)
    return engine
