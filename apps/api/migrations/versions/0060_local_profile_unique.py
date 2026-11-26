"""One local profile per library.

Revision ID: 0060_local_profile_unique
Revises: 0059_remove_deck_default_importance
Create Date: 2026-11-26

The application already treats the local profile as a singleton, but the
fallback ``IntegrityError`` path could only run if a second ``is_local`` row
existed. This partial unique index makes that invariant a database rule. If a
library already carries more than one local row, the oldest is kept and the
rest are demoted to ordinary users.

The downgrade drops the index; the singleton row itself is untouched.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0060_local_profile_unique"
down_revision: str | None = "0059_remove_deck_default_importance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 58
PREVIOUS_SCHEMA_VERSION = 57
INDEX_NAME = "uq_users_local_profile"


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    users = sa.table(
        "users",
        sa.column("user_id", sa.Uuid()),
        sa.column("is_local", sa.Boolean()),
        sa.column("created_at", sa.DateTime()),
    )
    local_ids = list(
        op.get_bind()
        .execute(
            sa.select(users.c.user_id)
            .where(users.c.is_local.is_(True))
            .order_by(users.c.created_at, users.c.user_id)
        )
        .scalars()
    )
    if len(local_ids) > 1:
        # Keep the oldest local profile; the extras cannot be local after the
        # singleton rule is enforced.
        op.get_bind().execute(
            sa.update(users)
            .where(users.c.user_id.in_(local_ids[1:]))
            .values(is_local=False)
        )
    op.create_index(
        INDEX_NAME,
        "users",
        ["is_local"],
        unique=True,
        sqlite_where=sa.text("is_local = 1"),
        postgresql_where=sa.text("is_local"),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(INDEX_NAME, table_name="users")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
