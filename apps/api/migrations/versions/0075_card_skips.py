"""Same-day card skips (ADR 0262).

Revision ID: 0075_card_skips
Revises: 0074_document_folders
Create Date: 2026-12-15

Adds ``card_skips``: one row per skipped card holding the study day and the
number of reviews graded today after which the card may return. A row is
ignored once its study day is past. Skips never change the card's due date or
FSRS state.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0075_card_skips"
down_revision: str | None = "0074_document_folders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 72
PREVIOUS_SCHEMA_VERSION = 71


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "card_skips",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column("study_day", sa.String(length=10), nullable=False),
        sa.Column("after_grade_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_skips_user_id_card_id_cards",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "after_grade_count >= 1",
            name="ck_card_skips_after_grade_count",
        ),
    )
    op.create_index(
        "ix_card_skips_user_id_study_day",
        "card_skips",
        ["user_id", "study_day"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_card_skips_user_id_study_day",
        table_name="card_skips",
    )
    op.drop_table("card_skips")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
