"""Document comments field (ADR 0280).

Revision ID: 0076_document_comments
Revises: 0075_card_skips
Create Date: 2026-12-25

Adds optional Markdown ``comments`` to documents for reading-time commentary.
``body``, ``summary``, and all other document fields keep their names.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0076_document_comments"
down_revision: str | None = "0075_card_skips"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 73
PREVIOUS_SCHEMA_VERSION = 72


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column(
            "comments",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("documents", "comments")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
