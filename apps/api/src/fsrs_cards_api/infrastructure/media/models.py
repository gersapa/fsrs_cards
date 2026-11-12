"""Companion media store tables.

Media lives in its own SQLite file beside the library so the main database stays
small. These tables deliberately use a separate ``MetaData``: the main Alembic
chain does not manage the companion schema. ``store.ensure_media_schema``
creates and version-checks them.
"""

from __future__ import annotations

from sqlalchemy import (
    CheckConstraint,
    Column,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    String,
    Table,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import NAMING_CONVENTION, UtcDateTime

media_metadata = MetaData(naming_convention=NAMING_CONVENTION)

media_meta = Table(
    "media_meta",
    media_metadata,
    Column("id", Integer, primary_key=True),
    Column("schema_version", Integer, nullable=False),
    Column("library_id", Uuid(as_uuid=True), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
)

media_files = Table(
    "media_files",
    media_metadata,
    Column("media_id", Uuid(as_uuid=True), primary_key=True),
    # The companion cannot reference the main database's users table. Ownership
    # is enforced by every query, and by the content service before deletion.
    Column("user_id", Uuid(as_uuid=True), nullable=False),
    Column("sha256", String(64), nullable=False),
    Column("mime_type", String(32), nullable=False),
    Column("original_name", String(255), nullable=False),
    Column("byte_size", Integer, nullable=False),
    Column("width", Integer, nullable=False),
    Column("height", Integer, nullable=False),
    # Desktop rows store the image in the content-addressed blob root and keep
    # this NULL; hosted PostgreSQL rows keep the BLOB here.
    Column("content", LargeBinary(), nullable=True),
    Column("storage_name", String(255), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("deleted_at", UtcDateTime(), nullable=True),
    UniqueConstraint("user_id", "sha256", name="uq_media_files_user_id_sha256"),
    CheckConstraint("byte_size > 0", name="ck_media_files_byte_size"),
    CheckConstraint("width > 0 AND height > 0", name="ck_media_files_dimensions"),
    CheckConstraint(
        "mime_type IN ('image/png', 'image/jpeg', 'image/webp')",
        name="ck_media_files_mime_type",
    ),
)

Index(
    "ix_media_files_user_id_created_at",
    media_files.c.user_id,
    media_files.c.created_at,
)
Index(
    "ix_media_files_storage_name",
    media_files.c.storage_name,
)
Index(
    "ix_media_files_user_id_deleted_at",
    media_files.c.user_id,
    media_files.c.deleted_at,
)

# Tags are plain canonical strings per user and media. The companion database
# cannot rely on SQLite foreign-key enforcement, so media deletion removes
# these rows explicitly in the repository.
media_tags = Table(
    "media_tags",
    media_metadata,
    Column("user_id", Uuid(as_uuid=True), primary_key=True),
    Column("media_id", Uuid(as_uuid=True), primary_key=True),
    Column("tag", String(64), primary_key=True),
    Column("created_at", UtcDateTime(), nullable=False),
)

Index(
    "ix_media_tags_user_id_tag",
    media_tags.c.user_id,
    media_tags.c.tag,
)
Index(
    "ix_media_tags_media_id",
    media_tags.c.media_id,
)
