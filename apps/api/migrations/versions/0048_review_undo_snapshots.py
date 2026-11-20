"""Review undo snapshots: the pre-review values used to reverse one grade.

Revision ID: 0048_review_undo_snapshots
Revises: 0047_content_recycle_bin
Create Date: 2026-11-20
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.database.base import UtcDateTime
from fsrs_cards_api.infrastructure.fsrs_adapter.types import UuidBlob

revision: str = "0048_review_undo_snapshots"
down_revision: str | None = "0047_content_recycle_bin"
branch_labels: str | None = None
depends_on: str | None = None

SCHEMA_VERSION = 46
PREVIOUS_SCHEMA_VERSION = 45


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "review_undo_snapshots",
        sa.Column("log_id", UuidBlob(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("due_before", UtcDateTime(), nullable=False),
        sa.Column("last_review_before", UtcDateTime(), nullable=True),
        sa.Column("leech_action", sa.String(length=16), nullable=True),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("log_id", name="pk_review_undo_snapshots"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_review_undo_snapshots_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "log_id"],
            ["review_logs.user_id", "review_logs.log_id"],
            name="fk_review_undo_snapshots_user_id_log_id_review_logs",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_review_undo_snapshots_user_id_card_id_cards",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "user_id",
            "card_id",
            name="uq_review_undo_snapshots_user_id_card_id",
        ),
        sa.CheckConstraint(
            "leech_action IS NULL OR leech_action IN ('suspend', 'tag', 'tag_present')",
            name="ck_review_undo_snapshots_leech_action",
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_table("review_undo_snapshots")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
