"""Store review-log identifiers as 16-byte BLOBs on SQLite.

Revision ID: 0046_review_log_id_blob
Revises: 0045_review_log_compact
Create Date: 2026-11-13
"""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0046_review_log_id_blob"
down_revision: str | None = "0045_review_log_compact"
branch_labels: str | None = None
depends_on: str | None = None

SCHEMA_VERSION = 44
PREVIOUS_SCHEMA_VERSION = 43

# (table, UUID column, primary key used to match old and new rows)
TABLES = (
    ("review_logs", "log_id", "log_id"),
    ("review_session_items", "log_id", "item_id"),
    ("card_presentations", "review_log_id", "presentation_id"),
)


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _uuid_blob(value: Any) -> bytes | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        return value
    return UUID(str(value)).bytes


def _uuid_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        return UUID(bytes=value).hex
    return UUID(str(value)).hex


def _register_sqlite_functions(connection: sa.engine.Connection) -> None:
    raw = getattr(connection.connection, "driver_connection", connection.connection)
    for name, function in (
        ("fsrs_uuid_blob", _uuid_blob),
        ("fsrs_uuid_text", _uuid_text),
    ):
        try:
            raw.create_function(name, 1, function, deterministic=True)
        except TypeError:
            raw.create_function(name, 1, function)


def _quote_identifier(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


def _table_columns(connection: sa.engine.Connection, table: str) -> list[str]:
    return [
        row[1]
        for row in connection.execute(
            sa.text(f"PRAGMA table_info({_quote_identifier(table)})")
        )
    ]


def _column_type(connection: sa.engine.Connection, table: str, column: str) -> str:
    for row in connection.execute(
        sa.text(f"PRAGMA table_info({_quote_identifier(table)})")
    ):
        if row[1] == column:
            return str(row[2]).upper()
    raise RuntimeError(f"{table}.{column} does not exist")


def _assert_table_equal(
    connection: sa.engine.Connection,
    *,
    old_table: str,
    new_table: str,
    uuid_column: str,
    pk_column: str,
) -> None:
    new_uuid_type = _column_type(connection, new_table, uuid_column)
    if pk_column == uuid_column:
        if "BLOB" in new_uuid_type:
            join = f"fsrs_uuid_blob(old.{uuid_column}) = new.{uuid_column}"
        else:
            join = f"old.{uuid_column} = fsrs_uuid_blob(new.{uuid_column})"
    else:
        join = f"old.{pk_column} = new.{pk_column}"
    comparisons: list[str] = []
    for column in _table_columns(connection, old_table):
        if column == uuid_column:
            if "BLOB" in new_uuid_type:
                comparisons.append(
                    f"fsrs_uuid_blob(old.{column}) IS NOT new.{column}"
                )
            else:
                comparisons.append(
                    f"fsrs_uuid_text(old.{column}) IS NOT new.{column}"
                )
        else:
            comparisons.append(f"old.{column} IS NOT new.{column}")
    mismatch = connection.execute(
        sa.text(
            f"SELECT COUNT(*) FROM {old_table} old "
            f"LEFT JOIN {new_table} new ON {join} "
            f"WHERE new.{pk_column} IS NULL OR "
            + " OR ".join(comparisons)
        )
    ).scalar_one()
    extra = connection.execute(
        sa.text(
            f"SELECT COUNT(*) FROM {new_table} new "
            f"LEFT JOIN {old_table} old ON {join} "
            f"WHERE old.{pk_column} IS NULL"
        )
    ).scalar_one()
    if mismatch or extra:
        raise RuntimeError(
            f"{old_table} UUID migration mismatch: {mismatch} changed, {extra} extra"
        )


def _converted_ddl(
    connection: sa.engine.Connection,
    *,
    table: str,
    uuid_column: str,
    legacy: bool,
) -> str:
    ddl = connection.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=:name"
        ),
        {"name": table},
    ).scalar_one()
    new_table = f"{table}__new"
    new_ddl, renamed = re.subn(
        rf'^CREATE TABLE\s+"?{re.escape(table)}"?',
        f'CREATE TABLE "{new_table}"',
        ddl,
        count=1,
        flags=re.IGNORECASE,
    )
    if renamed != 1:
        raise RuntimeError(f"could not rename the {table} CREATE TABLE statement")
    if legacy:
        pattern = rf'(\b{re.escape(uuid_column)}\s+)BLOB(?:\(\d+\))?'
        replacement = r"\1CHAR(32)"
    else:
        pattern = rf'(\b{re.escape(uuid_column)}\s+)CHAR\(32\)'
        replacement = r"\1BLOB"
    new_ddl, changed = re.subn(
        pattern, replacement, new_ddl, count=1, flags=re.IGNORECASE
    )
    if changed != 1:
        raise RuntimeError(
            f"could not convert {table}.{uuid_column} to the expected type"
        )
    return new_ddl


def _rebuild_table(
    connection: sa.engine.Connection,
    *,
    table: str,
    uuid_column: str,
    pk_column: str,
    legacy: bool,
) -> None:
    new_table = f"{table}__new"
    connection.execute(sa.text(_converted_ddl(
        connection,
        table=table,
        uuid_column=uuid_column,
        legacy=legacy,
    )))
    columns = _table_columns(connection, table)
    converter = "fsrs_uuid_text" if legacy else "fsrs_uuid_blob"
    selected = [
        f"{converter}({column})" if column == uuid_column else column
        for column in columns
    ]
    connection.execute(
        sa.text(
            f"INSERT INTO {new_table} ({', '.join(columns)}) "
            f"SELECT {', '.join(selected)} FROM {table}"
        )
    )
    _assert_table_equal(
        connection,
        old_table=table,
        new_table=new_table,
        uuid_column=uuid_column,
        pk_column=pk_column,
    )
    indexes = connection.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='index' "
            "AND tbl_name=:name AND sql IS NOT NULL"
        ),
        {"name": table},
    ).fetchall()
    connection.execute(sa.text(f"DROP TABLE {table}"))
    connection.execute(sa.text(f'ALTER TABLE "{new_table}" RENAME TO "{table}"'))
    for (index_sql,) in indexes:
        connection.execute(sa.text(index_sql))
    connection.execute(sa.text(f"ANALYZE {table}"))


def _audit_text_ids(connection: sa.engine.Connection) -> None:
    for table, column, _ in TABLES:
        bad = connection.execute(
            sa.text(
                f"SELECT COUNT(*) FROM {table} WHERE {column} IS NOT NULL AND "
                f"(length({column}) <> 32 OR {column} <> lower({column}) "
                f"OR {column} GLOB '*[^0-9a-f]*')"
            )
        ).scalar_one()
        if bad:
            raise RuntimeError(
                f"{table}.{column} has {bad} values that are not canonical "
                "lowercase 32-character hex"
            )


def _audit_blob_ids(connection: sa.engine.Connection) -> None:
    for table, column, _ in TABLES:
        bad = connection.execute(
            sa.text(
                f"SELECT COUNT(*) FROM {table} WHERE {column} IS NOT NULL "
                f"AND length({column}) <> 16"
            )
        ).scalar_one()
        if bad:
            raise RuntimeError(
                f"{table}.{column} has {bad} values that are not 16-byte BLOBs"
            )


def _upgrade_sqlite() -> None:
    connection = op.get_bind()
    _register_sqlite_functions(connection)
    _audit_text_ids(connection)
    for table, uuid_column, pk_column in TABLES:
        _rebuild_table(
            connection,
            table=table,
            uuid_column=uuid_column,
            pk_column=pk_column,
            legacy=False,
        )
    violations = connection.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
    if violations:
        raise RuntimeError(f"review-log UUID migration broke foreign keys: {violations}")
    _set_schema_version(SCHEMA_VERSION)


def _downgrade_sqlite() -> None:
    connection = op.get_bind()
    _register_sqlite_functions(connection)
    _audit_blob_ids(connection)
    for table, uuid_column, pk_column in reversed(TABLES):
        _rebuild_table(
            connection,
            table=table,
            uuid_column=uuid_column,
            pk_column=pk_column,
            legacy=True,
        )
    violations = connection.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
    if violations:
        raise RuntimeError(f"review-log UUID downgrade broke foreign keys: {violations}")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)


def upgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        _upgrade_sqlite()
    else:
        # PostgreSQL already stores these identifiers as native UUIDs.
        _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    if op.get_bind().dialect.name == "sqlite":
        _downgrade_sqlite()
    else:
        _set_schema_version(PREVIOUS_SCHEMA_VERSION)
