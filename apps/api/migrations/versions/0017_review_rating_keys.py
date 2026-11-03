"""Per-user keyboard shortcuts for the four review ratings.

Revision ID: 0017_review_rating_keys
Revises: 0016_template_editing
Create Date: 2026-11-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017_review_rating_keys"
down_revision: str | None = "0016_template_editing"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 17


def upgrade() -> None:
    op.create_table(
        "review_rating_keys",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=8), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_review_rating_keys_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "rating"),
        sa.CheckConstraint(
            "rating >= 1 AND rating <= 4",
            name="ck_review_rating_keys_rating",
        ),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("review_rating_keys")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 16"))
