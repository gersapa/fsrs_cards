"""Multiple-choice card presentations and their displayed option order.

Revision ID: 0005_presentations
Revises: 0004_sessions
Create Date: 2026-10-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_presentations"
down_revision: str | None = "0004_sessions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 5


def upgrade() -> None:
    op.create_table(
        "card_presentations",
        sa.Column("presentation_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("review_log_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("served_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("selected_option_id", sa.Uuid(), nullable=True),
        sa.Column("is_correct", sa.Boolean(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_presentations_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "review_log_id"],
            ["review_logs.user_id", "review_logs.log_id"],
            name="fk_card_presentations_user_id_review_log_id_review_logs",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["selected_option_id"],
            ["note_options.option_id"],
            name="fk_card_presentations_selected_option_id_note_options",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "review_log_id",
            name="uq_card_presentations_user_id_review_log_id",
        ),
    )
    op.create_index(
        "ix_card_presentations_user_id_card_id_created_at",
        "card_presentations",
        ["user_id", "card_id", "created_at"],
    )
    op.create_index(
        "ix_card_presentations_user_id_card_id_answered_at",
        "card_presentations",
        ["user_id", "card_id", "answered_at"],
    )

    op.create_table(
        "card_presentation_options",
        sa.Column(
            "presentation_id",
            sa.Uuid(),
            sa.ForeignKey("card_presentations.presentation_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "option_id",
            sa.Uuid(),
            sa.ForeignKey("note_options.option_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("display_position", sa.Integer(), nullable=False),
        sa.Column("text", sa.String(length=2000), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.UniqueConstraint(
            "presentation_id",
            "display_position",
            name="uq_card_presentation_options_presentation_id_display_position",
        ),
        sa.CheckConstraint(
            "display_position >= 0 AND display_position <= 7",
            name="ck_card_presentation_options_display_position",
        ),
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("card_presentation_options")
    op.drop_table("card_presentations")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 4"))
