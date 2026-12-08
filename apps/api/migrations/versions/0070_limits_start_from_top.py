"""Preset switch for Anki's "Limits start from top".

Revision ID: 0070_limits_start_from_top
Revises: 0069_new_cards_ignore_review_limit
Create Date: 2026-12-08

When a preset enables this switch, studying one of its subdecks also obeys every
higher-level deck's daily new/review limit, in addition to the selected deck's
own limit. The selected deck's limit already caps the total gathered from its
subtree when subdecks are studied; that part is option-independent.

The switch defaults to false, matching Anki, so existing presets keep their
current behavior. The downgrade drops the switch and restores schema version 66.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0070_limits_start_from_top"
down_revision: str | None = "0069_new_cards_ignore_review_limit"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 67
PREVIOUS_SCHEMA_VERSION = 66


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
            "limits_start_from_top",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("preset_options", "limits_start_from_top")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
