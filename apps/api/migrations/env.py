"""Alembic environment for the FSRS Cards library schema."""

from __future__ import annotations

import os
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import Column, MetaData, String, Table, engine_from_config, inspect, pool
from sqlalchemy.engine import make_url

from fsrs_cards_api.infrastructure.assistant import (  # noqa: F401
    automation_tokens as automation_token_models,
)
from fsrs_cards_api.infrastructure.assistant import models as assistant_models  # noqa: F401
from fsrs_cards_api.infrastructure.backup import models as backup_models  # noqa: F401
from fsrs_cards_api.infrastructure.content import models as content_models  # noqa: F401
from fsrs_cards_api.infrastructure.database import models  # noqa: F401
from fsrs_cards_api.infrastructure.database.base import metadata
from fsrs_cards_api.infrastructure.exam_planning import (  # noqa: F401
    models as exam_planning_models,
)
from fsrs_cards_api.infrastructure.fsrs_adapter import models as fsrs_models  # noqa: F401
from fsrs_cards_api.infrastructure.identity import tokens as identity_tokens  # noqa: F401
from fsrs_cards_api.infrastructure.retrieval import models as retrieval_models  # noqa: F401
from fsrs_cards_api.infrastructure.reviews import models as review_models  # noqa: F401
from fsrs_cards_api.infrastructure.sessions import models as session_models  # noqa: F401

config = context.config

if config.config_file_name is not None:
    # Migrations run in-process at desktop startup; do not silence the app's
    # loggers when the ini logging config is applied.
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = metadata

DEFAULT_DATABASE_URL = "sqlite+pysqlite:///data/library.sqlite"

# Alembic creates ``alembic_version.version_num`` as VARCHAR(32), but several
# revision ids are longer (currently up to 36 characters). SQLite ignores the
# declared width; PostgreSQL enforces it and rejects the migration chain.
VERSION_TABLE = "alembic_version"
VERSION_NUM_LENGTH = 64


def ensure_version_table_width(connection) -> None:
    """Create or widen ``alembic_version`` so long revision ids fit."""
    if VERSION_TABLE not in inspect(connection).get_table_names():
        Table(
            VERSION_TABLE,
            MetaData(),
            Column("version_num", String(VERSION_NUM_LENGTH), primary_key=True),
        ).create(connection)
    elif connection.dialect.name == "postgresql":
        connection.exec_driver_sql(
            f"ALTER TABLE {VERSION_TABLE} ALTER COLUMN version_num "
            f"TYPE VARCHAR({VERSION_NUM_LENGTH})"
        )


def database_url() -> str:
    return (
        os.environ.get("DATABASE_URL")
        or config.get_main_option("sqlalchemy.url")
        or DEFAULT_DATABASE_URL
    )


def ensure_sqlite_parent(url: str) -> None:
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return
    database = parsed.database
    if not database or database == ":memory:":
        return
    Path(database).expanduser().parent.mkdir(parents=True, exist_ok=True)


def run_migrations_offline() -> None:
    context.configure(
        url=database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=True,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = database_url()
    ensure_sqlite_parent(url)
    section = config.get_section(config.config_ini_section, {})
    section["sqlalchemy.url"] = url
    connectable = engine_from_config(
        section,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        if connection.dialect.name == "sqlite":
            # Batch-mode table rebuilds (Alembic's SQLite path) drop and
            # recreate referenced tables; FK enforcement must be off for the
            # migration connection. Runtime connections turn it back on in
            # infrastructure/database/engine.py.
            connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
            connection.exec_driver_sql("PRAGMA journal_mode=WAL")
        ensure_version_table_width(connection)
        if connection.in_transaction():
            connection.commit()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=True,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()
        # SQLite's legacy transaction handling can auto-commit DDL while the
        # surrounding transaction (including alembic_version) is rolled back
        # when the connection closes. Commit explicitly so the revision row and
        # seeded data are durable.
        if connection.in_transaction():
            connection.commit()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
