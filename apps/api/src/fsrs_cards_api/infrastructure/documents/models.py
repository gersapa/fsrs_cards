"""Standalone documents table."""

from __future__ import annotations

from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

document_folders = Table(
    "document_folders",
    metadata,
    Column("folder_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("parent_id", Uuid(as_uuid=True), nullable=True),
    Column("name", String(200), nullable=False),
    Column("position", Integer, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "parent_id"],
        ["document_folders.user_id", "document_folders.folder_id"],
        name="fk_document_folders_user_id_parent_id_document_folders",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "folder_id",
        name="uq_document_folders_user_id_folder_id",
    ),
    CheckConstraint("position >= 0", name="ck_document_folders_position"),
)

Index(
    "ix_document_folders_user_id_parent_id",
    document_folders.c.user_id,
    document_folders.c.parent_id,
)
Index(
    "ix_document_folders_user_id_updated_at",
    document_folders.c.user_id,
    document_folders.c.updated_at,
)

documents = Table(
    "documents",
    metadata,
    Column("document_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("title", String(200), nullable=False, server_default=""),
    Column("body", Text, nullable=False, server_default=""),
    Column("context", Text, nullable=False, server_default=""),
    Column("summary", Text, nullable=False, server_default=""),
    Column("comments", Text, nullable=False, server_default=""),
    Column("source", Text, nullable=False, server_default=""),
    Column(
        "folder_id",
        Uuid(as_uuid=True),
        ForeignKey("document_folders.folder_id", ondelete="SET NULL"),
        nullable=True,
    ),
    Column("deleted_at", UtcDateTime(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
    UniqueConstraint(
        "user_id",
        "document_id",
        name="uq_documents_user_id_document_id",
    ),
)

Index(
    "ix_documents_user_id_deleted_at",
    documents.c.user_id,
    documents.c.deleted_at,
)
Index(
    "ix_documents_user_id_updated_at",
    documents.c.user_id,
    documents.c.updated_at,
)
Index(
    "ix_documents_user_id_folder_id",
    documents.c.user_id,
    documents.c.folder_id,
)

document_tags = Table(
    "document_tags",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column(
        "document_id",
        Uuid(as_uuid=True),
        ForeignKey("documents.document_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("tag", String(512), nullable=False),
    PrimaryKeyConstraint("document_id", "tag", name="pk_document_tags"),
)

Index(
    "ix_document_tags_user_id_tag",
    document_tags.c.user_id,
    document_tags.c.tag,
)
