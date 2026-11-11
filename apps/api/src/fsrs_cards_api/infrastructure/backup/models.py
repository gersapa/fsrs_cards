"""Backup preference table."""

from __future__ import annotations

from sqlalchemy import (
    Boolean,
    Column,
    ForeignKey,
    Integer,
    Table,
    Text,
    Uuid,
    text,
    true,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

backup_settings = Table(
    "backup_settings",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    # NULL means the default <library_dir>/backups folder.
    Column("directory", Text, nullable=True),
    Column(
        "auto_interval_minutes",
        Integer,
        nullable=False,
        server_default="30",
    ),
    Column("recent_count", Integer, nullable=False, server_default="10"),
    Column("daily_count", Integer, nullable=False, server_default="7"),
    Column("weekly_count", Integer, nullable=False, server_default="4"),
    Column("monthly_count", Integer, nullable=False, server_default="6"),
    Column(
        "external_reminder_enabled",
        Boolean,
        nullable=False,
        server_default=true(),
    ),
    Column(
        "external_reminder_amount",
        Integer,
        nullable=False,
        server_default="1",
    ),
    Column(
        "external_reminder_unit",
        Text,
        nullable=False,
        server_default="weeks",
    ),
    Column("external_default_directory", Text, nullable=True),
    Column(
        "external_reminder_started_at",
        UtcDateTime(),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    ),
    Column("external_last_export_at", UtcDateTime(), nullable=True),
    Column("external_snoozed_until", UtcDateTime(), nullable=True),
    Column("updated_at", UtcDateTime(), nullable=False),
)
