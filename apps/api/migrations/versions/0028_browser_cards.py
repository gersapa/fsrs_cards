"""One-row-per-actionable-card browser projection.

Revision ID: 0028_browser_cards
Revises: 0027_browser_search_index
"""

from __future__ import annotations

from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision = "0028_browser_cards"
down_revision = "0027_browser_search_index"
branch_labels = None
depends_on = None

SCHEMA_VERSION = 28

INDEXES = (
    ("ix_browser_cards_user_id_sort_prefix", ["user_id", "sort_prefix"]),
    ("ix_browser_cards_user_id_answer_prefix", ["user_id", "answer_prefix"]),
    ("ix_browser_cards_user_id_tags_prefix", ["user_id", "tags_prefix"]),
    (
        "ix_browser_cards_user_id_template_name_fold",
        ["user_id", "template_name_fold"],
    ),
    ("ix_browser_cards_user_id_note_id", ["user_id", "note_id"]),
    ("ix_browser_cards_user_id_deck_id", ["user_id", "deck_id"]),
    ("ix_browser_cards_user_id_note_type_id", ["user_id", "note_type_id"]),
    ("ix_browser_cards_user_id_state", ["user_id", "state"]),
    ("ix_browser_cards_user_id_due", ["user_id", "due"]),
    ("ix_browser_cards_user_id_created_at", ["user_id", "created_at"]),
    ("ix_browser_cards_user_id_updated_at", ["user_id", "updated_at"]),
)


def upgrade() -> None:
    op.create_table(
        "browser_cards",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column("card_definition_id", sa.Uuid(), nullable=False),
        sa.Column("note_id", sa.Uuid(), nullable=False),
        sa.Column("note_type_id", sa.Uuid(), nullable=False),
        sa.Column("deck_id", sa.Uuid(), nullable=False),
        sa.Column("template_key", sa.String(length=50), nullable=False),
        sa.Column("template_name", sa.String(length=100), nullable=False),
        sa.Column("template_name_fold", sa.String(length=300), nullable=False),
        sa.Column("definition_ordinal", sa.Integer(), nullable=False),
        sa.Column("fields", sa.JSON(), nullable=False),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("search_text_raw", sa.Text(), nullable=False),
        sa.Column("search_text_fold", sa.Text(), nullable=False),
        sa.Column("has_searchable_fields", sa.Boolean(), nullable=False),
        sa.Column("sort_text", sa.Text(), nullable=False),
        sa.Column("answer_text", sa.Text(), nullable=False),
        sa.Column("tags_text", sa.Text(), nullable=False),
        sa.Column("sort_prefix", sa.String(length=200), nullable=False),
        sa.Column("answer_prefix", sa.String(length=200), nullable=False),
        sa.Column("tags_prefix", sa.String(length=200), nullable=False),
        sa.Column("state", sa.Integer(), nullable=False),
        sa.Column("due", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reps", sa.Integer(), nullable=False),
        sa.Column("lapses", sa.Integer(), nullable=False),
        sa.Column("stability", sa.Float(), nullable=True),
        sa.Column("difficulty", sa.Float(), nullable=True),
        sa.Column("last_review", sa.DateTime(timezone=True), nullable=True),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column("flag", sa.Integer(), nullable=False),
        sa.Column("suspended", sa.Boolean(), nullable=False),
        sa.Column("burial_until", sa.String(length=10), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "definition_ordinal >= 0",
            name="ck_browser_cards_ordinal",
        ),
    )
    for name, columns in INDEXES:
        op.create_index(name, "browser_cards", columns)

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
    for name, _columns in reversed(INDEXES):
        op.drop_index(name, table_name="browser_cards")
    op.drop_table("browser_cards")
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": 27},
    )
