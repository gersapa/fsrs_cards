"""Browser metric columns derived from cards, presets, and review logs.

Revision ID: 0034_browser_metrics
Revises: 0033_suggestion_settings
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision: str = "0034_browser_metrics"
down_revision: str | None = "0033_suggestion_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 32

COLUMNS: tuple[sa.Column[object], ...] = (
    sa.Column(
        "note_type_name",
        sa.String(length=100),
        nullable=False,
        server_default="",
    ),
    sa.Column(
        "note_type_name_fold",
        sa.String(length=300),
        nullable=False,
        server_default="",
    ),
    sa.Column("retention", sa.Float(), nullable=False, server_default="0.9"),
    sa.Column("interval_days", sa.Float(), nullable=True),
    sa.Column("first_review", sa.DateTime(timezone=True), nullable=True),
    sa.Column("first_review_day", sa.Date(), nullable=True),
    sa.Column("last_review_day", sa.Date(), nullable=True),
    sa.Column("review_count", sa.Integer(), nullable=False, server_default="0"),
    sa.Column(
        "duration_total_ms",
        sa.Integer(),
        nullable=False,
        server_default="0",
    ),
    sa.Column(
        "duration_count",
        sa.Integer(),
        nullable=False,
        server_default="0",
    ),
    sa.Column("priority_avg", sa.Float(), nullable=False, server_default="3"),
    sa.Column(
        "priority_breakdown",
        sa.JSON(),
        nullable=False,
        server_default=sa.text("'[]'"),
    ),
    sa.Column("postponed_count", sa.Integer(), nullable=False, server_default="0"),
)


def upgrade() -> None:
    for column in COLUMNS:
        op.add_column("browser_cards", column)

    bind = op.get_bind()
    for (raw_user_id,) in bind.execute(sa.text("select user_id from users")):
        SqlBrowserIndexRepository(bind).rebuild_user(  # type: ignore[arg-type]
            UUID(str(raw_user_id))
        )
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": SCHEMA_VERSION},
    )
    bind.execute(sa.text("ANALYZE"))


def downgrade() -> None:
    for column in reversed(COLUMNS):
        op.drop_column("browser_cards", column.name)
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": 31},
    )
