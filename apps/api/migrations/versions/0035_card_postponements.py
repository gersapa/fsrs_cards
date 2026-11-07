"""Append-only card postponements and the per-card counter.

Revision ID: 0035_card_postponements
Revises: 0034_browser_metrics
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision: str = "0035_card_postponements"
down_revision: str | None = "0034_browser_metrics"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 33


def upgrade() -> None:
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
        sa.CheckConstraint(
            "days >= 0",
            name="ck_card_postponements_days",
        ),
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

    bind = op.get_bind()
    for (raw_user_id,) in bind.execute(sa.text("select user_id from users")):
        SqlBrowserIndexRepository(bind).rebuild_user(  # type: ignore[arg-type]
            UUID(str(raw_user_id))
        )
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": SCHEMA_VERSION},
    )
    bind.execute(sa.text("ANALYZE"))


def downgrade() -> None:
    op.execute(sa.text("update browser_cards set postponed_count = 0"))
    op.drop_index("ix_card_postponements_user_id_created_at", table_name="card_postponements")
    op.drop_index("ix_card_postponements_user_id_card_id", table_name="card_postponements")
    op.drop_table("card_postponements")
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": 32},
    )
