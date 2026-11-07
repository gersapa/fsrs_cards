"""Rename card postponements to schedule changes and add direction.

Revision ID: 0036_card_schedule_changes
Revises: 0035_card_postponements
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision: str = "0036_card_schedule_changes"
down_revision: str | None = "0035_card_postponements"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 34
PREVIOUS_SCHEMA_VERSION = 33


def _create_schedule_changes() -> None:
    op.create_table(
        "card_schedule_changes",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("old_due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("new_due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_schedule_changes_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "event_id",
            name="uq_card_schedule_changes_user_id_event_id",
        ),
        sa.CheckConstraint(
            "kind in ('postponed', 'advanced')",
            name="ck_card_schedule_changes_kind",
        ),
        sa.CheckConstraint("days >= 0", name="ck_card_schedule_changes_days"),
    )
    op.create_index(
        "ix_card_schedule_changes_user_id_card_id",
        "card_schedule_changes",
        ["user_id", "card_id"],
    )
    op.create_index(
        "ix_card_schedule_changes_user_id_created_at",
        "card_schedule_changes",
        ["user_id", "created_at"],
    )


def _create_postponements() -> None:
    op.create_table(
        "card_postponements",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("old_due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("new_due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_postponements_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "event_id",
            name="uq_card_postponements_user_id_event_id",
        ),
        sa.CheckConstraint("days >= 0", name="ck_card_postponements_days"),
    )
    op.create_index(
        "ix_card_postponements_user_id_card_id",
        "card_postponements",
        ["user_id", "card_id"],
    )
    op.create_index(
        "ix_card_postponements_user_id_created_at",
        "card_postponements",
        ["user_id", "created_at"],
    )


def _rebuild_browser_index() -> None:
    bind = op.get_bind()
    for (raw_user_id,) in bind.execute(sa.text("select user_id from users")):
        SqlBrowserIndexRepository(bind).rebuild_user(  # type: ignore[arg-type]
            UUID(str(raw_user_id))
        )


def upgrade() -> None:
    _create_schedule_changes()
    op.execute(
        sa.text(
            """
            insert into card_schedule_changes
                (event_id, user_id, card_id, kind, old_due, new_due, days, created_at)
            select event_id, user_id, card_id, 'postponed', old_due, new_due,
                   days, created_at
            from card_postponements
            """
        )
    )
    op.drop_index(
        "ix_card_postponements_user_id_created_at",
        table_name="card_postponements",
    )
    op.drop_index(
        "ix_card_postponements_user_id_card_id",
        table_name="card_postponements",
    )
    op.drop_table("card_postponements")

    _rebuild_browser_index()
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": SCHEMA_VERSION},
    )
    bind.execute(sa.text("ANALYZE"))


def downgrade() -> None:
    _create_postponements()
    op.execute(
        sa.text(
            """
            insert into card_postponements
                (event_id, user_id, card_id, old_due, new_due, days, created_at)
            select event_id, user_id, card_id, old_due, new_due, days, created_at
            from card_schedule_changes
            where kind = 'postponed'
            """
        )
    )
    op.drop_index(
        "ix_card_schedule_changes_user_id_created_at",
        table_name="card_schedule_changes",
    )
    op.drop_index(
        "ix_card_schedule_changes_user_id_card_id",
        table_name="card_schedule_changes",
    )
    op.drop_table("card_schedule_changes")

    _rebuild_browser_index()
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": PREVIOUS_SCHEMA_VERSION},
    )
