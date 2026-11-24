"""Stamp the selected grade model on every persisted exam plan.

Revision ID: 0053_exam_plan_grade_model_provenance
Revises: 0052_optimizer_session_mode
Create Date: 2026-11-23
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053_exam_plan_grade_model_provenance"
down_revision: str | None = "0052_optimizer_session_mode"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 51
PREVIOUS_SCHEMA_VERSION = 50


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.add_column(
        "exam_plans",
        sa.Column("grade_model_id", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "exam_plans",
        sa.Column("grade_model_version", sa.String(length=128), nullable=True),
    )
    op.add_column(
        "exam_plans",
        sa.Column("grade_model_source", sa.String(length=16), nullable=True),
    )
    op.add_column(
        "exam_plans",
        sa.Column(
            "grade_model_artifact_hash",
            sa.String(length=64),
            nullable=True,
        ),
    )
    op.add_column(
        "exam_plans",
        sa.Column("grade_model_label", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "exam_plans",
        sa.Column(
            "grade_model_personalized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_column("exam_plans", "grade_model_personalized")
    op.drop_column("exam_plans", "grade_model_label")
    op.drop_column("exam_plans", "grade_model_artifact_hash")
    op.drop_column("exam_plans", "grade_model_source")
    op.drop_column("exam_plans", "grade_model_version")
    op.drop_column("exam_plans", "grade_model_id")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
