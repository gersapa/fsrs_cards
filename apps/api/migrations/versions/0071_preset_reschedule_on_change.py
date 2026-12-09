"""Preset switch for rescheduling cards when FSRS settings change.

Revision ID: 0071_preset_reschedule_on_change
Revises: 0070_limits_start_from_top
Create Date: 2026-12-08

Anki's ``Reschedule cards on change``. It defaults to false, so saving a preset
never changes existing due dates until the user opts in. When a preset enables
it, the app offers to replay every review card's history under the new FSRS
parameters or desired retention.

The downgrade drops the switch and restores schema version 67; presets return to
prospective-only changes.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0071_preset_reschedule_on_change"
down_revision: str | None = "0070_limits_start_from_top"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 68
PREVIOUS_SCHEMA_VERSION = 67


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
            "reschedule_on_change",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("preset_options", "reschedule_on_change")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
