"""Assistant proposal batches, items, and append-only events.

Revision ID: 0023_assistant_proposals
Revises: 0022_mc_explanation
Create Date: 2026-11-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023_assistant_proposals"
down_revision: str | None = "0022_mc_explanation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 23


def upgrade() -> None:
    op.create_table(
        "assistant_proposal_batches",
        sa.Column("batch_id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("client_request_id", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("source_provider", sa.String(length=32), nullable=True),
        sa.Column("source_model", sa.String(length=64), nullable=True),
        sa.Column("context_hash", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_assistant_batches_user_id_users",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "user_id",
            "client_request_id",
            name="uq_assistant_batches_user_request",
        ),
    )
    op.create_index(
        "ix_assistant_batches_user_status_created",
        "assistant_proposal_batches",
        ["user_id", "status", "created_at"],
    )

    op.create_table(
        "assistant_proposal_items",
        sa.Column("item_id", sa.Uuid(), primary_key=True),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("target_note_id", sa.Uuid(), nullable=True),
        sa.Column("target_deck_id", sa.Uuid(), nullable=True),
        sa.Column("target_note_type_id", sa.Uuid(), nullable=True),
        sa.Column("label", sa.String(length=200), nullable=True),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("validation", sa.JSON(), nullable=True),
        sa.Column("before", sa.JSON(), nullable=True),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["batch_id"],
            ["assistant_proposal_batches.batch_id"],
            name="fk_assistant_items_batch_id_batches",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_assistant_items_user_id_users",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "batch_id",
            "ordinal",
            name="uq_assistant_items_batch_ordinal",
        ),
    )
    op.create_index(
        "ix_assistant_items_user_status",
        "assistant_proposal_items",
        ["user_id", "status"],
    )

    op.create_table(
        "assistant_proposal_events",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=True),
        sa.Column("event", sa.String(length=32), nullable=False),
        sa.Column("detail", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_assistant_events_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["batch_id"],
            ["assistant_proposal_batches.batch_id"],
            name="fk_assistant_events_batch_id_batches",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_assistant_events_batch_created",
        "assistant_proposal_events",
        ["batch_id", "created_at"],
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("assistant_proposal_events")
    op.drop_table("assistant_proposal_items")
    op.drop_table("assistant_proposal_batches")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=22
        )
    )
