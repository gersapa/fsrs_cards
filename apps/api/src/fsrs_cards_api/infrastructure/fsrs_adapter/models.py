"""Tables owned by the fsrs-full persistence adapter.

The schema is a public interoperability contract (see
``docs/architecture/database.md``). Names, indexes, and constraints are stable;
changes require a migration and a ``library_meta.schema_version`` bump.
"""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.types import (
    RetentionSourceCode,
    StudyDayInt,
    UtcDateTimeMicros,
    UuidBlob,
)

presets = Table(
    "presets",
    metadata,
    Column("preset_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("name", String(200), nullable=False),
    # 21 FSRS-6 weights, stored as a JSON array of numbers.
    Column("parameters", JSON, nullable=False),
    Column("desired_retention", Float, nullable=False),
    # Step lists are stored as JSON arrays of whole seconds.
    Column("learning_steps", JSON, nullable=False),
    Column("relearning_steps", JSON, nullable=False),
    Column("maximum_interval", Integer, nullable=False),
    Column("enable_fuzzing", Boolean, nullable=False),
    Column("new_per_day", Integer, nullable=False),
    Column("reviews_per_day", Integer, nullable=False),
    Column("version", Integer, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    UniqueConstraint("user_id", "preset_id", name="uq_presets_user_id_preset_id"),
    CheckConstraint(
        "desired_retention > 0 AND desired_retention < 1",
        name="ck_presets_desired_retention",
    ),
    CheckConstraint("maximum_interval >= 1", name="ck_presets_maximum_interval"),
    CheckConstraint(
        "new_per_day >= 0 AND reviews_per_day >= 0",
        name="ck_presets_daily_limits",
    ),
    CheckConstraint("version >= 0", name="ck_presets_version"),
)

Index("ix_presets_user_id", presets.c.user_id)

cards = Table(
    "cards",
    metadata,
    Column("card_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("preset_id", Uuid(as_uuid=True), nullable=False),
    Column("state", Integer, nullable=False),
    Column("step", Integer, nullable=True),
    Column("stability", Float, nullable=True),
    Column("difficulty", Float, nullable=True),
    Column("due", UtcDateTime(), nullable=False),
    Column("last_review", UtcDateTime(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    Column("reps", Integer, nullable=False),
    Column("lapses", Integer, nullable=False),
    Column("retention_override", Float, nullable=True),
    Column("version", Integer, nullable=False),
    ForeignKeyConstraint(
        ["user_id", "preset_id"],
        ["presets.user_id", "presets.preset_id"],
        name="fk_cards_user_id_preset_id_presets",
        ondelete="RESTRICT",
    ),
    UniqueConstraint("user_id", "card_id", name="uq_cards_user_id_card_id"),
    CheckConstraint("state IN (0, 1, 2, 3)", name="ck_cards_state"),
    CheckConstraint("reps >= 0", name="ck_cards_reps"),
    CheckConstraint("lapses >= 0 AND lapses <= reps", name="ck_cards_lapses"),
    CheckConstraint("version >= 0", name="ck_cards_version"),
    CheckConstraint(
        "stability IS NULL OR stability > 0",
        name="ck_cards_stability",
    ),
    CheckConstraint(
        "difficulty IS NULL OR (difficulty >= 1 AND difficulty <= 10)",
        name="ck_cards_difficulty",
    ),
    CheckConstraint(
        "retention_override IS NULL OR "
        "(retention_override > 0 AND retention_override < 1)",
        name="ck_cards_retention_override",
    ),
)

Index(
    "ix_cards_user_id_preset_id_state_due_card_id",
    cards.c.user_id,
    cards.c.preset_id,
    cards.c.state,
    cards.c.due,
    cards.c.card_id,
)
Index(
    "ix_cards_user_id_preset_id_state_created_at_card_id",
    cards.c.user_id,
    cards.c.preset_id,
    cards.c.state,
    cards.c.created_at,
    cards.c.card_id,
)

review_logs = Table(
    "review_logs",
    metadata,
    Column("log_id", UuidBlob(), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    # preset_id is intentionally not a foreign key: logs are append-only history
    # and must survive deleting a preset that no card references any more.
    Column("preset_id", Uuid(as_uuid=True), nullable=False),
    Column("preset_version", Integer, nullable=False),
    Column("sequence", Integer, nullable=False),
    Column("parameters_hash", String(64), nullable=False),
    Column("rating", Integer, nullable=False),
    Column("review_time", UtcDateTimeMicros(), nullable=False),
    Column("study_day", StudyDayInt(), nullable=False),
    Column("timezone", String(64), nullable=False),
    Column("day_start_hour", Integer, nullable=False),
    Column("utc_offset_minutes", Integer, nullable=False),
    Column("elapsed_study_days", Integer, nullable=False),
    Column("elapsed_engine_days", Integer, nullable=False),
    Column("effective_desired_retention", Float, nullable=False),
    Column("retention_source", RetentionSourceCode(), nullable=False),
    Column("state_before", Integer, nullable=False),
    Column("step_before", Integer, nullable=True),
    Column("stability_before", Float, nullable=True),
    Column("difficulty_before", Float, nullable=True),
    Column("state_after", Integer, nullable=False),
    Column("step_after", Integer, nullable=True),
    Column("stability_after", Float, nullable=False),
    Column("difficulty_after", Float, nullable=False),
    Column("scheduled_interval_days", Integer, nullable=False),
    Column("scheduled_interval_seconds", Integer, nullable=False),
    Column("duration_ms", Integer, nullable=True),
    Column("created_at", UtcDateTimeMicros(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_review_logs_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    UniqueConstraint("user_id", "log_id", name="uq_review_logs_user_id_log_id"),
    UniqueConstraint(
        "user_id",
        "card_id",
        "sequence",
        name="uq_review_logs_user_id_card_id_sequence",
    ),
    CheckConstraint("rating IN (1, 2, 3, 4)", name="ck_review_logs_rating"),
    CheckConstraint(
        "state_before IN (0, 1, 2, 3) AND state_after IN (0, 1, 2, 3)",
        name="ck_review_logs_states",
    ),
    CheckConstraint(
        "state_after <> 0",
        name="ck_review_logs_state_after_not_new",
    ),
    CheckConstraint(
        "day_start_hour >= 0 AND day_start_hour <= 23",
        name="ck_review_logs_day_start_hour",
    ),
    CheckConstraint(
        "elapsed_study_days >= 0 AND elapsed_engine_days >= 0",
        name="ck_review_logs_elapsed_days",
    ),
    CheckConstraint(
        "effective_desired_retention > 0 AND effective_desired_retention < 1",
        name="ck_review_logs_retention",
    ),
    CheckConstraint(
        "scheduled_interval_days >= 0 AND scheduled_interval_seconds >= 0",
        name="ck_review_logs_intervals",
    ),
    CheckConstraint(
        "duration_ms IS NULL OR duration_ms >= 0",
        name="ck_review_logs_duration",
    ),
    CheckConstraint("preset_version >= 0", name="ck_review_logs_preset_version"),
    CheckConstraint("sequence >= 0", name="ck_review_logs_sequence"),
    CheckConstraint(
        "retention_source IN (0, 1, 2)",
        name="ck_review_logs_retention_source",
    ),
)

Index(
    "ix_review_logs_user_id_card_id_review_time",
    review_logs.c.user_id,
    review_logs.c.card_id,
    review_logs.c.review_time,
)
Index(
    "ix_review_logs_user_id_preset_id_study_day_state_before_rating",
    review_logs.c.user_id,
    review_logs.c.preset_id,
    review_logs.c.study_day,
    review_logs.c.state_before,
    review_logs.c.rating,
)
Index(
    "ix_review_logs_user_id_study_day_state_before",
    review_logs.c.user_id,
    review_logs.c.study_day,
    review_logs.c.state_before,
)

user_settings = Table(
    "user_settings",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("timezone", String(64), nullable=False),
    Column("day_start_hour", Integer, nullable=False),
    Column(
        "default_preset_id",
        Uuid(as_uuid=True),
        ForeignKey("presets.preset_id", ondelete="SET NULL"),
        nullable=True,
    ),
    Column("version", Integer, nullable=False),
    CheckConstraint(
        "day_start_hour >= 0 AND day_start_hour <= 23",
        name="ck_user_settings_day_start_hour",
    ),
    CheckConstraint("version >= 0", name="ck_user_settings_version"),
)
