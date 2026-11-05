"""Assistant proposal tables.

A batch is one model-proposed set of changes; an item is one proposed note (or,
in later slices, one tag/rewrite/move). Events are insert-only audit records.
The proposal store is durable user data, so it lives in the portable library
file rather than browser storage.
"""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Column,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

assistant_proposal_batches = Table(
    "assistant_proposal_batches",
    metadata,
    Column("batch_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("client_request_id", String(64), nullable=False),
    Column("kind", String(32), nullable=False),
    Column("status", String(16), nullable=False),
    Column("title", String(200), nullable=False),
    Column("source_provider", String(32), nullable=True),
    Column("source_model", String(64), nullable=True),
    Column("context_hash", String(64), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("decided_at", UtcDateTime(), nullable=True),
    Column("applied_at", UtcDateTime(), nullable=True),
    Column("error", Text(), nullable=True),
    UniqueConstraint(
        "user_id",
        "client_request_id",
        name="uq_assistant_batches_user_request",
    ),
    Index(
        "ix_assistant_batches_user_status_created",
        "user_id",
        "status",
        "created_at",
    ),
)

assistant_proposal_items = Table(
    "assistant_proposal_items",
    metadata,
    Column("item_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "batch_id",
        Uuid(as_uuid=True),
        ForeignKey("assistant_proposal_batches.batch_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("ordinal", Integer(), nullable=False),
    Column("kind", String(32), nullable=False),
    Column("status", String(16), nullable=False),
    Column("target_note_id", Uuid(as_uuid=True), nullable=True),
    Column("target_deck_id", Uuid(as_uuid=True), nullable=True),
    Column("target_note_type_id", Uuid(as_uuid=True), nullable=True),
    Column("label", String(200), nullable=True),
    Column("payload", JSON(), nullable=False),
    Column("validation", JSON(), nullable=True),
    Column("before", JSON(), nullable=True),
    Column("result", JSON(), nullable=True),
    Column("content_hash", String(64), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("decided_at", UtcDateTime(), nullable=True),
    UniqueConstraint("batch_id", "ordinal", name="uq_assistant_items_batch_ordinal"),
    Index("ix_assistant_items_user_status", "user_id", "status"),
)

assistant_proposal_events = Table(
    "assistant_proposal_events",
    metadata,
    Column("event_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column(
        "batch_id",
        Uuid(as_uuid=True),
        ForeignKey("assistant_proposal_batches.batch_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("item_id", Uuid(as_uuid=True), nullable=True),
    Column("event", String(32), nullable=False),
    Column("detail", JSON(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Index(
        "ix_assistant_events_batch_created",
        "batch_id",
        "created_at",
    ),
)
