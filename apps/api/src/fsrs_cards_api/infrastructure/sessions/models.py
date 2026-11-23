"""Review session and session item tables."""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    text,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (  # noqa: F401
    cards,
    review_logs,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.types import UuidBlob

review_sessions = Table(
    "review_sessions",
    metadata,
    Column("session_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("mode", String(16), nullable=False),
    Column("allow_ahead", Boolean, nullable=False),
    Column("scope_schema_version", Integer, nullable=False),
    Column("scope_json", JSON, nullable=False),
    Column("settings_schema_version", Integer, nullable=False),
    Column("settings_json", JSON, nullable=False),
    Column("seed", BigInteger, nullable=False),
    Column("target_count", Integer, nullable=True),
    Column("coverage_json", JSON, nullable=False),
    Column("queue_as_of", UtcDateTime(), nullable=False),
    Column("status", String(16), nullable=False),
    Column("ended_reason", String(32), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    Column("ended_at", UtcDateTime(), nullable=True),
    Column("deleted_at", UtcDateTime(), nullable=True),
    UniqueConstraint(
        "user_id",
        "session_id",
        name="uq_review_sessions_user_id_session_id",
    ),
    CheckConstraint(
        "mode IN ('normal', 'weighted', 'filtered', 'optimizer')",
        name="ck_review_sessions_mode",
    ),
    CheckConstraint(
        "status IN ('active', 'paused', 'ended', 'abandoned')",
        name="ck_review_sessions_status",
    ),
    CheckConstraint(
        "scope_schema_version >= 1 AND settings_schema_version >= 1",
        name="ck_review_sessions_schema_versions",
    ),
    CheckConstraint(
        "target_count IS NULL OR target_count >= 0",
        name="ck_review_sessions_target_count",
    ),
)

Index(
    "ix_review_sessions_user_id_created_at",
    review_sessions.c.user_id,
    review_sessions.c.created_at,
)
Index(
    "ix_review_sessions_user_id_deleted_at",
    review_sessions.c.user_id,
    review_sessions.c.deleted_at,
)
Index(
    "uq_review_sessions_active_user",
    review_sessions.c.user_id,
    unique=True,
    sqlite_where=text("status = 'active'"),
    postgresql_where=text("status = 'active'"),
)

review_session_items = Table(
    "review_session_items",
    metadata,
    Column("item_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("session_id", Uuid(as_uuid=True), nullable=False),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("source_kind", String(16), nullable=False),
    Column("status", String(16), nullable=False),
    Column("log_id", UuidBlob(), nullable=True),
    Column("ordinal", Integer, nullable=False),
    Column("original_due", UtcDateTime(), nullable=False),
    Column("study_day", Date, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    Column("reviewed_at", UtcDateTime(), nullable=True),
    ForeignKeyConstraint(
        ["user_id", "session_id"],
        ["review_sessions.user_id", "review_sessions.session_id"],
        name="fk_review_session_items_user_id_session_id_review_sessions",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_review_session_items_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "log_id"],
        ["review_logs.user_id", "review_logs.log_id"],
        name="fk_review_session_items_user_id_log_id_review_logs",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "log_id",
        name="uq_review_session_items_user_id_log_id",
    ),
    UniqueConstraint(
        "session_id",
        "ordinal",
        name="uq_review_session_items_session_id_ordinal",
    ),
    UniqueConstraint(
        "session_id",
        "card_id",
        name="uq_review_session_items_session_id_card_id",
    ),
    CheckConstraint(
        "source_kind IN ('normal', 'weighted', 'ahead', 'filtered', 'optimizer')",
        name="ck_review_session_items_source_kind",
    ),
    CheckConstraint(
        "status IN ('planned', 'reviewed', 'skipped')",
        name="ck_review_session_items_status",
    ),
    CheckConstraint("ordinal >= 0", name="ck_review_session_items_ordinal"),
)

Index(
    "ix_review_session_items_session_id_status",
    review_session_items.c.session_id,
    review_session_items.c.status,
)
Index(
    "ix_review_session_items_user_id_source_kind_study_day",
    review_session_items.c.user_id,
    review_session_items.c.source_kind,
    review_session_items.c.study_day,
)
