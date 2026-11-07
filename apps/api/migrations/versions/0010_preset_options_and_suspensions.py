"""Preset UI options, display order, leeches, timers, and card suspensions.

Revision ID: 0010_preset_options_and_suspensions
Revises: 0009_preset_optimization
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_preset_options_and_suspensions"
down_revision: str | None = "0009_preset_optimization"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 10


def upgrade() -> None:
    op.create_table(
        "preset_options",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("preset_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("leech_threshold", sa.Integer(), nullable=False, server_default="8"),
        sa.Column(
            "leech_action",
            sa.String(length=16),
            nullable=False,
            server_default="tag",
        ),
        sa.Column(
            "max_answer_seconds",
            sa.Integer(),
            nullable=False,
            server_default="60",
        ),
        sa.Column(
            "show_timer",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column(
            "stop_timer_on_answer",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "auto_advance_question_seconds",
            sa.Float(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "auto_advance_answer_seconds",
            sa.Float(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "auto_advance_question_action",
            sa.String(length=24),
            nullable=False,
            server_default="show_answer",
        ),
        sa.Column(
            "auto_advance_answer_action",
            sa.String(length=24),
            nullable=False,
            server_default="answer_good",
        ),
        sa.Column(
            "new_gather_order",
            sa.String(length=32),
            nullable=False,
            server_default="random_notes",
        ),
        sa.Column(
            "new_sort_order",
            sa.String(length=32),
            nullable=False,
            server_default="order_gathered",
        ),
        sa.Column(
            "new_review_order",
            sa.String(length=16),
            nullable=False,
            server_default="after",
        ),
        sa.Column(
            "interday_order",
            sa.String(length=16),
            nullable=False,
            server_default="before",
        ),
        sa.Column(
            "review_sort_order",
            sa.String(length=32),
            nullable=False,
            server_default="due_random",
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_preset_options_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "preset_id"],
            ["presets.user_id", "presets.preset_id"],
            name="fk_preset_options_user_id_preset_id_presets",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "preset_id"),
        sa.CheckConstraint("version >= 0", name="ck_preset_options_version"),
        sa.CheckConstraint(
            "leech_threshold >= 0 AND leech_threshold <= 100",
            name="ck_preset_options_leech_threshold",
        ),
        sa.CheckConstraint(
            "leech_action IN ('tag', 'suspend')",
            name="ck_preset_options_leech_action",
        ),
        sa.CheckConstraint(
            "max_answer_seconds >= 0",
            name="ck_preset_options_max_answer_seconds",
        ),
        sa.CheckConstraint(
            "auto_advance_question_seconds >= 0 AND auto_advance_answer_seconds >= 0",
            name="ck_preset_options_auto_advance",
        ),
        sa.CheckConstraint(
            "new_gather_order IN ('deck', 'deck_random_notes', 'ascending_position', "
            "'descending_position', 'random_notes', 'random_cards')",
            name="ck_preset_options_new_gather_order",
        ),
        sa.CheckConstraint(
            "new_sort_order IN ('card_type_order', 'order_gathered', 'card_type_random', "
            "'random_note_card_type', 'random')",
            name="ck_preset_options_new_sort_order",
        ),
        sa.CheckConstraint(
            "new_review_order IN ('mix', 'before', 'after')",
            name="ck_preset_options_new_review_order",
        ),
        sa.CheckConstraint(
            "interday_order IN ('mix', 'before', 'after')",
            name="ck_preset_options_interday_order",
        ),
        sa.CheckConstraint(
            "review_sort_order IN ('due_random', 'due_deck', 'deck_due', "
            "'ascending_intervals', 'descending_intervals', 'easy_first', "
            "'difficult_first', 'ascending_retrievability', "
            "'descending_retrievability', 'random', 'order_added', 'latest_added')",
            name="ck_preset_options_review_sort_order",
        ),
    )

    op.create_table(
        "card_suspensions",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.String(length=32), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_card_suspensions_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_suspensions_user_id_card_id_cards",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "card_id"),
        sa.CheckConstraint(
            "reason IN ('manual', 'leech')",
            name="ck_card_suspensions_reason",
        ),
    )
    op.create_index(
        "ix_card_suspensions_user_id_suspended_at",
        "card_suspensions",
        ["user_id", "suspended_at"],
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_card_suspensions_user_id_suspended_at",
        table_name="card_suspensions",
    )
    op.drop_table("card_suspensions")
    op.drop_table("preset_options")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 9"))
