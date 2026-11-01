"""Review sessions and their planned items.

Revision ID: 0004_sessions
Revises: 0003_content
Create Date: 2026-10-31

Slice 3 uses normal sessions; weighted, ahead, and filtered kinds reuse these
rows in later slices.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_sessions"
down_revision: str | None = "0003_content"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 4


def upgrade() -> None:
    op.create_table(
        "review_sessions",
        sa.Column("session_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("allow_ahead", sa.Boolean(), nullable=False),
        sa.Column("scope_schema_version", sa.Integer(), nullable=False),
        sa.Column("scope_json", sa.JSON(), nullable=False),
        sa.Column("settings_schema_version", sa.Integer(), nullable=False),
        sa.Column("settings_json", sa.JSON(), nullable=False),
        sa.Column("seed", sa.BigInteger(), nullable=False),
        sa.Column("target_count", sa.Integer(), nullable=True),
        sa.Column("coverage_json", sa.JSON(), nullable=False),
        sa.Column("queue_as_of", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("ended_reason", sa.String(length=32), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "user_id",
            "session_id",
            name="uq_review_sessions_user_id_session_id",
        ),
        sa.CheckConstraint(
            "mode IN ('normal', 'weighted', 'filtered')",
            name="ck_review_sessions_mode",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'paused', 'ended', 'abandoned')",
            name="ck_review_sessions_status",
        ),
        sa.CheckConstraint(
            "scope_schema_version >= 1 AND settings_schema_version >= 1",
            name="ck_review_sessions_schema_versions",
        ),
        sa.CheckConstraint(
            "target_count IS NULL OR target_count >= 0",
            name="ck_review_sessions_target_count",
        ),
    )
    op.create_index(
        "ix_review_sessions_user_id_created_at",
        "review_sessions",
        ["user_id", "created_at"],
    )
    op.create_index(
        "uq_review_sessions_active_user",
        "review_sessions",
        ["user_id"],
        unique=True,
        sqlite_where=sa.text("status = 'active'"),
        postgresql_where=sa.text("status = 'active'"),
    )

    op.create_table(
        "review_session_items",
        sa.Column("item_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("source_kind", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("log_id", sa.Uuid(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("original_due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id", "session_id"],
            ["review_sessions.user_id", "review_sessions.session_id"],
            name="fk_review_session_items_user_id_session_id_review_sessions",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_review_session_items_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "log_id"],
            ["review_logs.user_id", "review_logs.log_id"],
            name="fk_review_session_items_user_id_log_id_review_logs",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "log_id",
            name="uq_review_session_items_user_id_log_id",
        ),
        sa.UniqueConstraint(
            "session_id",
            "ordinal",
            name="uq_review_session_items_session_id_ordinal",
        ),
        sa.UniqueConstraint(
            "session_id",
            "card_id",
            name="uq_review_session_items_session_id_card_id",
        ),
        sa.CheckConstraint(
            "source_kind IN ('normal', 'weighted', 'ahead', 'filtered')",
            name="ck_review_session_items_source_kind",
        ),
        sa.CheckConstraint(
            "status IN ('planned', 'reviewed', 'skipped')",
            name="ck_review_session_items_status",
        ),
        sa.CheckConstraint("ordinal >= 0", name="ck_review_session_items_ordinal"),
    )
    op.create_index(
        "ix_review_session_items_session_id_status",
        "review_session_items",
        ["session_id", "status"],
    )
    op.create_index(
        "ix_review_session_items_user_id_source_kind_study_day",
        "review_session_items",
        ["user_id", "source_kind", "study_day"],
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("review_session_items")
    op.drop_table("review_sessions")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 3"))
