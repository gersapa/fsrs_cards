"""Track which statistics projection rule version each user's rows follow.

Revision ID: 0062_statistics_rule_version
Revises: 0061_statistics_projections
Create Date: 2026-11-26

``statistics_review_buckets`` bakes the elapsed-term boundaries (and therefore
the mature threshold) into its ``elapsed_bucket`` dimension. Changing those
rules would leave existing rows describing the old rules. Each user now stores
the rule version its projection was built with; a mismatch makes the read path
fall back to the exact raw log until ``scripts/recompute_statistics.py``
rebuilds the projection and stamps the current version.

Existing libraries are marked with rule version 1, which is the version the
projection shipped with in 0061.

See ADR 0210.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0062_statistics_rule_version"
down_revision: str | None = "0061_statistics_projections"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 60
PREVIOUS_SCHEMA_VERSION = 59


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "statistics_rule_version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("users", "statistics_rule_version")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
