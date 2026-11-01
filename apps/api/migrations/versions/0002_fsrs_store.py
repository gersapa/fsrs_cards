"""fsrs-core store: presets, cards, review logs, and user settings.

Revision ID: 0002_fsrs_store
Revises: 0001_baseline
Create Date: 2026-10-31

The schema is the public interoperability contract described in
``docs/architecture/database.md`` and ``fsrs-core/docs/db-contract.md``.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_fsrs_store"
down_revision: str | None = "0001_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 2


def upgrade() -> None:
    op.create_table(
        "presets",
        sa.Column("preset_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("parameters", sa.JSON(), nullable=False),
        sa.Column("desired_retention", sa.Float(), nullable=False),
        sa.Column("learning_steps", sa.JSON(), nullable=False),
        sa.Column("relearning_steps", sa.JSON(), nullable=False),
        sa.Column("maximum_interval", sa.Integer(), nullable=False),
        sa.Column("enable_fuzzing", sa.Boolean(), nullable=False),
        sa.Column("new_per_day", sa.Integer(), nullable=False),
        sa.Column("reviews_per_day", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "preset_id", name="uq_presets_user_id_preset_id"),
        sa.CheckConstraint(
            "desired_retention > 0 AND desired_retention < 1",
            name="ck_presets_desired_retention",
        ),
        sa.CheckConstraint("maximum_interval >= 1", name="ck_presets_maximum_interval"),
        sa.CheckConstraint(
            "new_per_day >= 0 AND reviews_per_day >= 0",
            name="ck_presets_daily_limits",
        ),
        sa.CheckConstraint("version >= 0", name="ck_presets_version"),
    )
    op.create_index("ix_presets_user_id", "presets", ["user_id"])

    op.create_table(
        "cards",
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("preset_id", sa.Uuid(), nullable=False),
        sa.Column("state", sa.Integer(), nullable=False),
        sa.Column("step", sa.Integer(), nullable=True),
        sa.Column("stability", sa.Float(), nullable=True),
        sa.Column("difficulty", sa.Float(), nullable=True),
        sa.Column("due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_review", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reps", sa.Integer(), nullable=False),
        sa.Column("lapses", sa.Integer(), nullable=False),
        sa.Column("retention_override", sa.Float(), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "preset_id"],
            ["presets.user_id", "presets.preset_id"],
            name="fk_cards_user_id_preset_id_presets",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("user_id", "card_id", name="uq_cards_user_id_card_id"),
        sa.CheckConstraint("state IN (0, 1, 2, 3)", name="ck_cards_state"),
        sa.CheckConstraint("reps >= 0", name="ck_cards_reps"),
        sa.CheckConstraint("lapses >= 0 AND lapses <= reps", name="ck_cards_lapses"),
        sa.CheckConstraint("version >= 0", name="ck_cards_version"),
        sa.CheckConstraint(
            "stability IS NULL OR stability > 0",
            name="ck_cards_stability",
        ),
        sa.CheckConstraint(
            "difficulty IS NULL OR (difficulty >= 1 AND difficulty <= 10)",
            name="ck_cards_difficulty",
        ),
        sa.CheckConstraint(
            "retention_override IS NULL OR "
            "(retention_override > 0 AND retention_override < 1)",
            name="ck_cards_retention_override",
        ),
    )
    op.create_index(
        "ix_cards_user_id_preset_id_state_due_card_id",
        "cards",
        ["user_id", "preset_id", "state", "due", "card_id"],
    )
    op.create_index(
        "ix_cards_user_id_preset_id_state_created_at_card_id",
        "cards",
        ["user_id", "preset_id", "state", "created_at", "card_id"],
    )

    op.create_table(
        "review_logs",
        sa.Column("log_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        # Deliberately not a foreign key: append-only history must survive a
        # preset that no card references any more.
        sa.Column("preset_id", sa.Uuid(), nullable=False),
        sa.Column("preset_version", sa.Integer(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("parameters_hash", sa.String(length=64), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("review_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("day_start_hour", sa.Integer(), nullable=False),
        sa.Column("utc_offset_minutes", sa.Integer(), nullable=False),
        sa.Column("elapsed_study_days", sa.Integer(), nullable=False),
        sa.Column("elapsed_engine_days", sa.Integer(), nullable=False),
        sa.Column("effective_desired_retention", sa.Float(), nullable=False),
        sa.Column("retention_source", sa.String(length=16), nullable=False),
        sa.Column("state_before", sa.Integer(), nullable=False),
        sa.Column("step_before", sa.Integer(), nullable=True),
        sa.Column("stability_before", sa.Float(), nullable=True),
        sa.Column("difficulty_before", sa.Float(), nullable=True),
        sa.Column("state_after", sa.Integer(), nullable=False),
        sa.Column("step_after", sa.Integer(), nullable=True),
        sa.Column("stability_after", sa.Float(), nullable=False),
        sa.Column("difficulty_after", sa.Float(), nullable=False),
        sa.Column("scheduled_interval_days", sa.Integer(), nullable=False),
        sa.Column("scheduled_interval_seconds", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_review_logs_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("user_id", "log_id", name="uq_review_logs_user_id_log_id"),
        sa.UniqueConstraint(
            "user_id",
            "card_id",
            "sequence",
            name="uq_review_logs_user_id_card_id_sequence",
        ),
        sa.CheckConstraint("rating IN (1, 2, 3, 4)", name="ck_review_logs_rating"),
        sa.CheckConstraint(
            "state_before IN (0, 1, 2, 3) AND state_after IN (0, 1, 2, 3)",
            name="ck_review_logs_states",
        ),
        sa.CheckConstraint("state_after <> 0", name="ck_review_logs_state_after_not_new"),
        sa.CheckConstraint(
            "day_start_hour >= 0 AND day_start_hour <= 23",
            name="ck_review_logs_day_start_hour",
        ),
        sa.CheckConstraint(
            "elapsed_study_days >= 0 AND elapsed_engine_days >= 0",
            name="ck_review_logs_elapsed_days",
        ),
        sa.CheckConstraint(
            "effective_desired_retention > 0 AND effective_desired_retention < 1",
            name="ck_review_logs_retention",
        ),
        sa.CheckConstraint(
            "scheduled_interval_days >= 0 AND scheduled_interval_seconds >= 0",
            name="ck_review_logs_intervals",
        ),
        sa.CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name="ck_review_logs_duration",
        ),
        sa.CheckConstraint("preset_version >= 0", name="ck_review_logs_preset_version"),
        sa.CheckConstraint("sequence >= 0", name="ck_review_logs_sequence"),
        sa.CheckConstraint(
            "retention_source IN ('card', 'deck', 'preset')",
            name="ck_review_logs_retention_source",
        ),
    )
    op.create_index(
        "ix_review_logs_user_id_card_id_review_time",
        "review_logs",
        ["user_id", "card_id", "review_time"],
    )
    op.create_index(
        "ix_review_logs_user_id_preset_id_study_day_state_before",
        "review_logs",
        ["user_id", "preset_id", "study_day", "state_before"],
    )
    op.create_index(
        "ix_review_logs_user_id_preset_id_study_day_rating",
        "review_logs",
        ["user_id", "preset_id", "study_day", "rating"],
    )

    op.create_table(
        "user_settings",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("day_start_hour", sa.Integer(), nullable=False),
        sa.Column(
            "default_preset_id",
            sa.Uuid(),
            sa.ForeignKey("presets.preset_id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "day_start_hour >= 0 AND day_start_hour <= 23",
            name="ck_user_settings_day_start_hour",
        ),
        sa.CheckConstraint("version >= 0", name="ck_user_settings_version"),
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("user_settings")
    op.drop_table("review_logs")
    op.drop_table("cards")
    op.drop_table("presets")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 1"))
