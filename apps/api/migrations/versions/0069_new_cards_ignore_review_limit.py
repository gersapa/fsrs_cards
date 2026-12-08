"""Preset switch for new cards ignoring the review limit.

Revision ID: 0069_new_cards_ignore_review_limit
Revises: 0068_burying_options_and_provenance
Create Date: 2026-12-08

Anki's ``New cards ignore review limit`` switch. It defaults to true, which is
the behavior every existing preset already had: the new and review allowances
are independent. When a preset turns it off, a deck introduces at most as many
new cards as it has review slots left for the day.

The downgrade drops the switch and restores schema version 65; presets return
to independent allowances.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0069_new_cards_ignore_review_limit"
down_revision: str | None = "0068_burying_options_and_provenance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 66
PREVIOUS_SCHEMA_VERSION = 65


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.add_column(
        "preset_options",
        sa.Column(
            "new_cards_ignore_review_limit",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("preset_options", "new_cards_ignore_review_limit")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
