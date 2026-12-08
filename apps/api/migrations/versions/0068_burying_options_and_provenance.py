"""Automatic sibling-burying preset switches and burial provenance.

Revision ID: 0068_burying_options_and_provenance
Revises: 0067_note_field_headings
Create Date: 2026-12-07

The deck preset gains the three Anki-style sibling-burying switches, all off by
default. ``card_burials`` gains a manual/auto discriminator and, for automatic
rows, the review log that caused the burial. Deleting that review (undo) cascades
away exactly its automatic burials; manual burials have no source and survive.

The downgrade drops the provenance columns and the three preset switches and
restores schema version 64. A downgrade loses automatic-burial provenance, then
drops the switches; manual burials remain.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.fsrs_adapter.types import UuidBlob

revision: str = "0068_burying_options_and_provenance"
down_revision: str | None = "0067_note_field_headings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 65
PREVIOUS_SCHEMA_VERSION = 64

_SWITCH_COLUMNS = (
    "bury_new_siblings",
    "bury_review_siblings",
    "bury_interday_learning_siblings",
)

_SOURCE_FK = "fk_card_burials_user_id_source_log_id_review_logs"
_REASON_CHECK = "ck_card_burials_reason"
_SOURCE_CHECK = "ck_card_burials_source_log"
_SOURCE_INDEX = "ix_card_burials_user_id_source_log_id"


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    for column in _SWITCH_COLUMNS:
        op.add_column(
            "preset_options",
            sa.Column(
                column,
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            ),
        )

    op.add_column(
        "card_burials",
        sa.Column(
            "reason",
            sa.String(16),
            nullable=False,
            server_default="manual",
        ),
    )
    op.add_column(
        "card_burials",
        sa.Column("source_log_id", UuidBlob(), nullable=True),
    )

    with op.batch_alter_table("card_burials") as batch:
        batch.create_check_constraint(
            _REASON_CHECK,
            "reason IN ('manual', 'auto')",
        )
        batch.create_check_constraint(
            _SOURCE_CHECK,
            "(reason = 'manual' AND source_log_id IS NULL) OR "
            "(reason = 'auto' AND source_log_id IS NOT NULL)",
        )
        batch.create_foreign_key(
            _SOURCE_FK,
            "review_logs",
            ["user_id", "source_log_id"],
            ["user_id", "log_id"],
            ondelete="CASCADE",
        )

    op.create_index(
        _SOURCE_INDEX,
        "card_burials",
        ["user_id", "source_log_id"],
    )

    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(_SOURCE_INDEX, table_name="card_burials")

    with op.batch_alter_table("card_burials") as batch:
        batch.drop_constraint(_SOURCE_FK, type_="foreignkey")
        batch.drop_constraint(_SOURCE_CHECK, type_="check")
        batch.drop_constraint(_REASON_CHECK, type_="check")

    op.drop_column("card_burials", "source_log_id")
    op.drop_column("card_burials", "reason")

    for column in _SWITCH_COLUMNS:
        op.drop_column("preset_options", column)

    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
