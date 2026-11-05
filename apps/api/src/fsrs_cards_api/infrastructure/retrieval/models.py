"""Hosted retrieval vector table.

SQLite uses the derived sidecar file instead; this table is created only on
PostgreSQL. It stores no note text, only the derived vector and its hash.
"""

from __future__ import annotations

from sqlalchemy import (
    Column,
    ForeignKey,
    LargeBinary,
    String,
    Table,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

retrieval_documents = Table(
    "retrieval_documents",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("note_id", Uuid(as_uuid=True), primary_key=True),
    Column("model_id", String(64), primary_key=True),
    Column("content_hash", String(64), nullable=False),
    Column("vector", LargeBinary(), nullable=False),
    Column("updated_at", UtcDateTime(), nullable=False),
)
