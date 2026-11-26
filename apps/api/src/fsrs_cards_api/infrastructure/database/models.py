"""Tables owned by the application scaffold.

Feature slices add their own tables here (or in a module-specific models file)
and import them from the Alembic environment so ``metadata`` is complete.
"""

from __future__ import annotations

from sqlalchemy import Boolean, Column, Index, Integer, String, Table, Uuid, true

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

library_meta = Table(
    "library_meta",
    metadata,
    Column("library_id", Uuid(as_uuid=True), primary_key=True),
    Column("schema_version", Integer, nullable=False),
    Column("app_version", String(32), nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
)

users = Table(
    "users",
    metadata,
    Column("user_id", Uuid(as_uuid=True), primary_key=True),
    Column("display_name", String(200), nullable=False),
    Column("is_local", Boolean, nullable=False),
    Column("email", String(320), nullable=True),
    Column("password_hash", String(255), nullable=True),
    Column("is_active", Boolean, nullable=False, server_default=true()),
    Column(
        "statistics_rule_version",
        Integer,
        nullable=False,
        server_default="1",
    ),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
)

Index("uq_users_email", users.c.email, unique=True)
