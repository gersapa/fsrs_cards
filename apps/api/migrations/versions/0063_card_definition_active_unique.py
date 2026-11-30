"""Unique card bindings only while they are active.

Revision ID: 0063_card_definition_active_unique
Revises: 0062_statistics_rule_version
Create Date: 2026-11-29

``card_definitions`` is soft-deletable, and a note-type conversion soft-deletes
the old binding before creating a new card for the same
``(note, template, ordinal)`` key. The full unique constraint made that
impossible on the way back: changing a note to a type it had already used hit
``storage rejected the write: duplicate value``. The constraint becomes a
partial unique index over active rows, matching the one-active-binding rule the
application already assumes.

``restore_cards`` now refuses a card whose key already has an active binding
instead of violating the index.

The downgrade restores the full constraint. Rows the upgraded application may
have created (a soft-deleted binding sharing a key with the active one) are
removed before the constraint is recreated, keeping the active row, else the
newest soft-deleted one.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0063_card_definition_active_unique"
down_revision: str | None = "0062_statistics_rule_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 61
PREVIOUS_SCHEMA_VERSION = 60
INDEX_NAME = "uq_card_definitions_user_id_note_id_template_id_ordinal"
KEY_COLUMNS = ("user_id", "note_id", "template_id", "ordinal")
_DELETE_CHUNK = 500


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _drop_key_constraint() -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("card_definitions") as batch:
            batch.drop_constraint(INDEX_NAME, type_="unique")
    else:
        op.drop_constraint(INDEX_NAME, "card_definitions", type_="unique")


def _create_key_constraint() -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("card_definitions") as batch:
            batch.create_unique_constraint(INDEX_NAME, list(KEY_COLUMNS))
    else:
        op.create_unique_constraint(
            INDEX_NAME, "card_definitions", list(KEY_COLUMNS)
        )


def _remove_duplicate_deleted_bindings() -> None:
    """Keep one binding per key so the full constraint can be restored."""
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT user_id, note_id, template_id, ordinal, "
            "card_definition_id, deleted_at, created_at "
            "FROM card_definitions "
            "ORDER BY user_id, note_id, template_id, ordinal, "
            "(deleted_at IS NULL) DESC, created_at DESC, card_definition_id"
        )
    )
    seen: set[tuple[Any, ...]] = set()
    duplicate_ids: list[Any] = []
    for row in rows:
        key = tuple(row[:4])
        if key in seen:
            duplicate_ids.append(row[4])
        else:
            seen.add(key)
    definitions = sa.table(
        "card_definitions",
        # No type: SQLite returns the stored hex string while PostgreSQL
        # returns a UUID, and both must bind back unchanged.
        sa.column("card_definition_id"),
    )
    for start in range(0, len(duplicate_ids), _DELETE_CHUNK):
        bind.execute(
            sa.delete(definitions).where(
                definitions.c.card_definition_id.in_(
                    duplicate_ids[start : start + _DELETE_CHUNK]
                )
            )
        )


def upgrade() -> None:
    _drop_key_constraint()
    op.create_index(
        INDEX_NAME,
        "card_definitions",
        list(KEY_COLUMNS),
        unique=True,
        sqlite_where=sa.text("deleted_at IS NULL"),
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(INDEX_NAME, table_name="card_definitions")
    _remove_duplicate_deleted_bindings()
    _create_key_constraint()
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
