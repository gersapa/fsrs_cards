"""Editable card templates: soft deletion for removed templates.

A template that creates a card type can be removed from its note type. Its card
rows are soft-deleted like any other deleted card, so the template row stays
referenced by the history; ``deleted_at`` hides it from note-type lists and
generation.

Revision ID: 0016_template_editing
Revises: 0015_field_customization
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_template_editing"
down_revision: str | None = "0015_field_customization"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 16


def upgrade() -> None:
    op.add_column(
        "card_templates",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_column("card_templates", "deleted_at")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 15"))
