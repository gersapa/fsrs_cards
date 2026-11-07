"""Per-user Fast Add suggestion settings.

Revision ID: 0033_suggestion_settings
Revises: 0032_optional_basic_copy_back
Create Date: 2026-11-06
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0033_suggestion_settings"
down_revision: str | None = "0032_optional_basic_copy_back"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 31


def upgrade() -> None:
    op.create_table(
        "suggestion_settings",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "max_tags", sa.Integer(), nullable=False, server_default="7"
        ),
        sa.Column(
            "tag_min_similarity",
            sa.Float(),
            nullable=False,
            server_default="0.30",
        ),
        sa.Column(
            "max_decks", sa.Integer(), nullable=False, server_default="4"
        ),
        sa.Column(
            "deck_min_similarity",
            sa.Float(),
            nullable=False,
            server_default="0.30",
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "max_tags >= 4 AND max_tags <= 10",
            name="ck_suggestion_settings_max_tags",
        ),
        sa.CheckConstraint(
            "tag_min_similarity >= 0.20 AND tag_min_similarity <= 1.00",
            name="ck_suggestion_settings_tag_min_similarity",
        ),
        sa.CheckConstraint(
            "max_decks >= 2 AND max_decks <= 8",
            name="ck_suggestion_settings_max_decks",
        ),
        sa.CheckConstraint(
            "deck_min_similarity >= 0.20 AND deck_min_similarity <= 1.00",
            name="ck_suggestion_settings_deck_min_similarity",
        ),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("suggestion_settings")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=30
        )
    )
