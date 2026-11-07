"""Deck priority multipliers for dynamic queue ordering.

Revision ID: 0011_deck_priority_weight
Revises: 0010_preset_options_and_suspensions
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_deck_priority_weight"
down_revision: str | None = "0010_preset_options_and_suspensions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 11


def upgrade() -> None:
    op.add_column(
        "decks",
        sa.Column(
            "priority_weight",
            sa.Integer(),
            nullable=False,
            server_default="50",
        ),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_column("decks", "priority_weight")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 10"))
