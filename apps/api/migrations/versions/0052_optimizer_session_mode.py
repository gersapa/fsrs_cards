"""Allow the explicit optimizer session mode and item kind.

Revision ID: 0052_optimizer_session_mode
Revises: 0051_exam_plans
Create Date: 2026-11-23
"""

from __future__ import annotations

import re
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0052_optimizer_session_mode"
down_revision: str | None = "0051_exam_plans"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 50
PREVIOUS_SCHEMA_VERSION = 49

_WIDENED_MODE = "'normal', 'weighted', 'filtered', 'optimizer'"
_LEGACY_MODE = "'normal', 'weighted', 'filtered'"
_WIDENED_ITEM_KIND = "'normal', 'weighted', 'ahead', 'filtered', 'optimizer'"
_LEGACY_ITEM_KIND = "'normal', 'weighted', 'ahead', 'filtered'"


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _quote(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


def _columns(connection: sa.engine.Connection, table: str) -> list[str]:
    rows = connection.execute(
        sa.text(f"PRAGMA table_info({_quote(table)})")
    ).fetchall()
    return [str(row[1]) for row in rows]


def _replace_check(
    ddl: str,
    *,
    column: str,
    values: str,
) -> str:
    pattern = re.compile(
        rf"(CHECK\s*\(\s*{re.escape(column)}\s+IN\s*\()([^)]*)(\))",
        re.IGNORECASE,
    )
    rewritten, count = pattern.subn(
        lambda match: f"{match.group(1)}{values}{match.group(3)}",
        ddl,
        count=1,
    )
    if count != 1:
        raise RuntimeError(f"could not rewrite the {column} CHECK in the table DDL")
    return rewritten


def _postgres_check_name(
    connection: sa.engine.Connection,
    *,
    table: str,
    column: str,
) -> str:
    name = connection.execute(
        sa.text(
            "SELECT conname FROM pg_constraint "
            "WHERE conrelid = to_regclass(:table) AND contype = 'c' "
            "AND pg_get_constraintdef(oid) LIKE :pattern"
        ),
        {"table": table, "pattern": f"%{column}%"},
    ).scalar_one_or_none()
    if name is None:
        raise RuntimeError(f"{table}.{column} has no CHECK constraint to replace")
    return str(name)


def _rebuild_sqlite_table(
    connection: sa.engine.Connection,
    *,
    table: str,
    column: str,
    values: str,
) -> None:
    row = connection.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=:name"
        ),
        {"name": table},
    ).fetchone()
    if row is None or row[0] is None:
        raise RuntimeError(f"{table} is missing from sqlite_master")
    ddl = _replace_check(str(row[0]), column=column, values=values)
    new_table = f"{table}__new"
    rewritten, count = re.subn(
        rf"^CREATE TABLE\s+\"?{re.escape(table)}\"?",
        f"CREATE TABLE {_quote(new_table)}",
        ddl,
        count=1,
        flags=re.IGNORECASE,
    )
    if count != 1:
        raise RuntimeError(f"could not rename {table} in its CREATE TABLE statement")
    connection.execute(sa.text(rewritten))

    columns = _columns(connection, table)
    column_sql = ", ".join(_quote(column) for column in columns)
    connection.execute(
        sa.text(
            f"INSERT INTO {_quote(new_table)} ({column_sql}) "
            f"SELECT {column_sql} FROM {_quote(table)}"
        )
    )
    old_count = connection.execute(
        sa.text(f"SELECT COUNT(*) FROM {_quote(table)}")
    ).scalar_one()
    new_count = connection.execute(
        sa.text(f"SELECT COUNT(*) FROM {_quote(new_table)}")
    ).scalar_one()
    if old_count != new_count:
        raise RuntimeError(f"{table} row count changed during the schema rebuild")

    indexes = connection.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='index' "
            "AND tbl_name=:name AND sql IS NOT NULL"
        ),
        {"name": table},
    ).fetchall()
    connection.execute(sa.text(f"DROP TABLE {_quote(table)}"))
    connection.execute(
        sa.text(f"ALTER TABLE {_quote(new_table)} RENAME TO {_quote(table)}")
    )
    for (index_sql,) in indexes:
        connection.execute(sa.text(str(index_sql)))
    connection.execute(sa.text(f"ANALYZE {_quote(table)}"))


def _upgrade_sqlite() -> None:
    connection = op.get_bind()
    _rebuild_sqlite_table(
        connection,
        table="review_session_items",
        column="source_kind",
        values=_WIDENED_ITEM_KIND,
    )
    _rebuild_sqlite_table(
        connection,
        table="review_sessions",
        column="mode",
        values=_WIDENED_MODE,
    )
    violations = connection.execute(
        sa.text("PRAGMA foreign_key_check")
    ).fetchall()
    if violations:
        raise RuntimeError(f"optimizer session migration broke foreign keys: {violations}")


def _downgrade_sqlite() -> None:
    connection = op.get_bind()
    connection.execute(
        sa.text("UPDATE review_sessions SET mode='normal' WHERE mode='optimizer'")
    )
    connection.execute(
        sa.text(
            "UPDATE review_session_items SET source_kind='normal' "
            "WHERE source_kind='optimizer'"
        )
    )
    _rebuild_sqlite_table(
        connection,
        table="review_session_items",
        column="source_kind",
        values=_LEGACY_ITEM_KIND,
    )
    _rebuild_sqlite_table(
        connection,
        table="review_sessions",
        column="mode",
        values=_LEGACY_MODE,
    )
    violations = connection.execute(
        sa.text("PRAGMA foreign_key_check")
    ).fetchall()
    if violations:
        raise RuntimeError(f"optimizer session downgrade broke foreign keys: {violations}")


def _replace_postgres_check(
    connection: sa.engine.Connection,
    *,
    table: str,
    column: str,
    values: str,
) -> None:
    name = _postgres_check_name(connection, table=table, column=column)
    # Raw DDL keeps the catalog name intact; Alembic's drop/create helpers
    # apply the metadata naming convention again and produce a doubled name.
    op.execute(
        sa.text(
            f"ALTER TABLE {_quote(table)} DROP CONSTRAINT {_quote(name)}"
        )
    )
    op.execute(
        sa.text(
            f"ALTER TABLE {_quote(table)} ADD CONSTRAINT {_quote(name)} "
            f"CHECK ({column} IN ({values}))"
        )
    )


def upgrade() -> None:
    connection = op.get_bind()
    if connection.dialect.name == "sqlite":
        _upgrade_sqlite()
    else:
        _replace_postgres_check(
            connection,
            table="review_sessions",
            column="mode",
            values=_WIDENED_MODE,
        )
        _replace_postgres_check(
            connection,
            table="review_session_items",
            column="source_kind",
            values=_WIDENED_ITEM_KIND,
        )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    connection = op.get_bind()
    if connection.dialect.name == "sqlite":
        _downgrade_sqlite()
    else:
        op.execute(
            sa.text("UPDATE review_sessions SET mode='normal' WHERE mode='optimizer'")
        )
        op.execute(
            sa.text(
                "UPDATE review_session_items SET source_kind='normal' "
                "WHERE source_kind='optimizer'"
            )
        )
        _replace_postgres_check(
            connection,
            table="review_sessions",
            column="mode",
            values=_LEGACY_MODE,
        )
        _replace_postgres_check(
            connection,
            table="review_session_items",
            column="source_kind",
            values=_LEGACY_ITEM_KIND,
        )
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
