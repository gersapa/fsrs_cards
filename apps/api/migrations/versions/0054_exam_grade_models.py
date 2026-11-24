"""Store aggregate grade models fitted from calibration exports.

Revision ID: 0054_exam_grade_models
Revises: 0053_exam_plan_grade_model_provenance
Create Date: 2026-11-24
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0054_exam_grade_models"
down_revision: str | None = "0053_exam_plan_grade_model_provenance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 52
PREVIOUS_SCHEMA_VERSION = 51


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "exam_grade_models",
        sa.Column("artifact_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("model_id", sa.String(length=64), nullable=False),
        sa.Column("model_version", sa.String(length=128), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("label", sa.String(length=64), nullable=False),
        sa.Column("artifact_hash", sa.String(length=64), nullable=False),
        sa.Column("personalized", sa.Boolean(), nullable=False),
        sa.Column("sufficient", sa.Boolean(), nullable=False),
        sa.Column("total_observations", sa.Integer(), nullable=False),
        sa.Column("test_observations", sa.Integer(), nullable=False),
        sa.Column("model_json", sa.JSON(), nullable=False),
        sa.Column("disclosure_json", sa.JSON(), nullable=False),
        sa.Column("export_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "artifact_hash",
            name="uq_exam_grade_models_user_id_artifact_hash",
        ),
    )
    op.create_index(
        "ix_exam_grade_models_user_id_created_at",
        "exam_grade_models",
        ["user_id", "created_at"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_exam_grade_models_user_id_created_at",
        table_name="exam_grade_models",
    )
    op.drop_table("exam_grade_models")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
