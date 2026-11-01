"""Card flags and manual burials for the review card-actions menu.

Revision ID: 0012_card_actions
Revises: 0011_deck_priority_weight
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_card_actions"
down_revision: str | None = "0011_deck_priority_weight"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 12


def upgrade() -> None:
    op.create_table(
        "card_flags",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("flag", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_card_flags_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_flags_user_id_card_id_cards",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "card_id"),
        sa.CheckConstraint("flag BETWEEN 1 AND 7", name="ck_card_flags_flag"),
    )
    op.create_table(
        "card_burials",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("buried_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("until_day", sa.String(length=10), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_card_burials_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_burials_user_id_card_id_cards",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "card_id"),
    )
    op.create_index(
        "ix_card_burials_user_id_until_day",
        "card_burials",
        ["user_id", "until_day"],
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_card_burials_user_id_until_day",
        table_name="card_burials",
    )
    op.drop_table("card_burials")
    op.drop_table("card_flags")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 11"))
