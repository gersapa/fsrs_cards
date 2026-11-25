"""Per-deck daily limits and today-only overrides.

Revision ID: 0055_deck_daily_limits
Revises: 0054_exam_grade_models
Create Date: 2026-11-24
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0055_deck_daily_limits"
down_revision: str | None = "0054_exam_grade_models"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 53
PREVIOUS_SCHEMA_VERSION = 52


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _study_day_type() -> Any:
    # Matches the StudyDayInt decorator: integer days on SQLite, DATE on
    # PostgreSQL.
    if op.get_bind().dialect.name == "sqlite":
        return sa.Integer()
    return sa.Date()


def upgrade() -> None:
    op.add_column(
        "decks",
        sa.Column("new_per_day", sa.Integer(), nullable=True),
    )
    op.add_column(
        "decks",
        sa.Column("reviews_per_day", sa.Integer(), nullable=True),
    )

    op.create_table(
        "deck_daily_limits_today",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("deck_id", sa.Uuid(), nullable=False),
        sa.Column("study_day", _study_day_type(), nullable=False),
        sa.Column("new_per_day", sa.Integer(), nullable=True),
        sa.Column("reviews_per_day", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_deck_daily_limits_today_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "deck_id"],
            ["decks.user_id", "decks.deck_id"],
            name="fk_deck_daily_limits_today_user_id_deck_id_decks",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "user_id",
            "deck_id",
            "study_day",
            name="pk_deck_daily_limits_today",
        ),
        sa.CheckConstraint(
            "new_per_day IS NULL OR new_per_day >= 0",
            name="ck_deck_daily_limits_today_new_per_day",
        ),
        sa.CheckConstraint(
            "reviews_per_day IS NULL OR reviews_per_day >= 0",
            name="ck_deck_daily_limits_today_reviews_per_day",
        ),
        sa.CheckConstraint(
            "new_per_day IS NOT NULL OR reviews_per_day IS NOT NULL",
            name="ck_deck_daily_limits_today_not_empty",
        ),
    )
    op.create_index(
        "ix_deck_daily_limits_today_user_id_study_day",
        "deck_daily_limits_today",
        ["user_id", "study_day"],
    )
    op.create_index(
        "ix_review_logs_user_id_study_day_state_before",
        "review_logs",
        ["user_id", "study_day", "state_before"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_review_logs_user_id_study_day_state_before",
        table_name="review_logs",
    )
    op.drop_index(
        "ix_deck_daily_limits_today_user_id_study_day",
        table_name="deck_daily_limits_today",
    )
    op.drop_table("deck_daily_limits_today")
    op.drop_column("decks", "reviews_per_day")
    op.drop_column("decks", "new_per_day")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
