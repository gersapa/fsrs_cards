"""Replace card priority with named importance tiers.

Revision ID: 0057_importance_tiers
Revises: 0056_basic_back_front_side
Create Date: 2026-11-24

The upgrade discards every explicit card priority: ``card_priorities`` is
dropped and ``card_importance`` starts empty, so every card resolves to tier c
(3). No note or deck importance exists yet; the browser projection is rebuilt
per user, so every card becomes tier 3 / source ``default`` with value 2.0.
The schema is reversible, but that reset content is not recoverable: the
downgrade recreates empty
``card_priorities`` and ``priority_labels`` tables and restores browser priority
3.
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision: str = "0057_importance_tiers"
down_revision: str | None = "0056_basic_back_front_side"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 55
PREVIOUS_SCHEMA_VERSION = 54

# (tier, label, value_tenths) — the three global defaults.
IMPORTANCE_DEFAULTS = (
    (1, "Vital", 90),
    (2, "High-Yield", 50),
    (3, "Testable", 20),
)


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _create_importance_labels() -> None:
    op.create_table(
        "importance_labels",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("tier", sa.Integer(), primary_key=True),
        sa.Column("label", sa.String(length=40), nullable=False),
        sa.Column("value_tenths", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "tier >= 1 AND tier <= 3",
            name="ck_importance_labels_tier",
        ),
        sa.CheckConstraint(
            "value_tenths >= 1 AND value_tenths <= 99",
            name="ck_importance_labels_value_tenths",
        ),
        sa.CheckConstraint(
            "length(trim(label)) > 0",
            name="ck_importance_labels_label",
        ),
    )


def _seed_importance_labels() -> None:
    bind = op.get_bind()
    for tier, label, value in IMPORTANCE_DEFAULTS:
        bind.execute(
            sa.text(
                "INSERT INTO importance_labels "
                "(user_id, tier, label, value_tenths, updated_at) "
                "SELECT user_id, :tier, :label, :value, CURRENT_TIMESTAMP "
                "FROM users"
            ),
            {"tier": tier, "label": label, "value": value},
        )


def _add_note_importance() -> None:
    # A batch rebuild of ``notes`` would rewrite the largest table; SQLite can
    # add the column (with an inline check) in place.
    if op.get_bind().dialect.name == "sqlite":
        op.execute(
            "ALTER TABLE notes ADD COLUMN importance SMALLINT "
            "CHECK (importance IS NULL OR (importance >= 1 AND importance <= 3))"
        )
    else:
        op.add_column(
            "notes",
            sa.Column("importance", sa.SmallInteger(), nullable=True),
        )
        op.create_check_constraint(
            "ck_notes_importance",
            "notes",
            "importance IS NULL OR (importance >= 1 AND importance <= 3)",
        )


def _drop_note_importance() -> None:
    if op.get_bind().dialect.name == "sqlite":
        # SQLite cannot drop a column referenced by a CHECK constraint in place.
        with op.batch_alter_table("notes") as batch:
            batch.drop_column("importance")
    else:
        op.drop_constraint("ck_notes_importance", "notes", type_="check")
        op.drop_column("notes", "importance")


def _create_card_importance() -> None:
    op.create_table(
        "card_importance",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column("tier", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_importance_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("tier >= 1 AND tier <= 3", name="ck_card_importance_tier"),
    )


def _create_card_priorities() -> None:
    op.create_table(
        "card_priorities",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("card_id", sa.Uuid(), primary_key=True),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_card_priorities_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "priority >= 1 AND priority <= 5",
            name="ck_card_priorities_priority",
        ),
    )


def _create_priority_labels() -> None:
    op.create_table(
        "priority_labels",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("priority", sa.Integer(), primary_key=True),
        sa.Column("label", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "priority >= 1 AND priority <= 5",
            name="ck_priority_labels_priority",
        ),
        sa.CheckConstraint(
            "length(trim(label)) > 0",
            name="ck_priority_labels_label",
        ),
    )


def _upgrade_decks() -> None:
    # The new scale is 10..99 tenths (1.0..9.9 in the UI). Clamp the old
    # 0..100 weights: 0 and 1-9 become 10, 50 stays 50, 100 becomes 99.
    op.execute(
        "UPDATE decks SET priority_weight = "
        "CASE WHEN priority_weight < 10 THEN 10 "
        "WHEN priority_weight > 99 THEN 99 "
        "ELSE priority_weight END"
    )
    with op.batch_alter_table("decks") as batch:
        batch.alter_column(
            "priority_weight",
            new_column_name="branch_importance_tenths",
            existing_type=sa.Integer(),
            existing_nullable=False,
            existing_server_default="50",
        )
        batch.add_column(
            sa.Column("default_importance_tier", sa.Integer(), nullable=True)
        )
        batch.create_check_constraint(
            "ck_decks_branch_importance_tenths",
            "branch_importance_tenths >= 10 AND branch_importance_tenths <= 99",
        )
        batch.create_check_constraint(
            "ck_decks_default_importance_tier",
            "default_importance_tier IS NULL OR "
            "(default_importance_tier >= 1 AND default_importance_tier <= 3)",
        )


def _downgrade_decks() -> None:
    with op.batch_alter_table("decks") as batch:
        batch.drop_constraint("ck_decks_branch_importance_tenths", type_="check")
        batch.drop_constraint("ck_decks_default_importance_tier", type_="check")
        batch.alter_column(
            "branch_importance_tenths",
            new_column_name="priority_weight",
            existing_type=sa.Integer(),
            existing_nullable=False,
            existing_server_default="50",
        )
        batch.drop_column("default_importance_tier")
    # The new minimum 10 maps back to the old closed-scale zero; 99 maps to 100.
    op.execute("UPDATE decks SET priority_weight = 0 WHERE priority_weight = 10")
    op.execute("UPDATE decks SET priority_weight = 100 WHERE priority_weight = 99")


def _upgrade_browser_cards() -> None:
    with op.batch_alter_table("browser_cards") as batch:
        batch.add_column(
            sa.Column(
                "importance_tier",
                sa.Integer(),
                nullable=False,
                server_default="3",
            )
        )
        batch.add_column(
            sa.Column(
                "importance_source",
                sa.String(length=8),
                nullable=False,
                server_default="default",
            )
        )
        batch.alter_column(
            "priority_avg",
            new_column_name="importance_avg",
            existing_type=sa.Float(),
            existing_nullable=False,
            existing_server_default="3",
            server_default="2",
        )
        batch.alter_column(
            "priority_breakdown",
            new_column_name="importance_breakdown",
            existing_type=sa.JSON(),
            existing_nullable=False,
            existing_server_default=sa.text("'[]'"),
        )
        batch.drop_column("priority")
        batch.create_check_constraint(
            "ck_browser_cards_importance_tier",
            "importance_tier >= 1 AND importance_tier <= 3",
        )
        batch.create_check_constraint(
            "ck_browser_cards_importance_source",
            "importance_source IN ('card', 'note', 'deck', 'default')",
        )
    # Rebuild per user so tiers, sources, the value average, and the
    # breakdown all match the new resolution. All cards resolve to c/2.0
    # because no note or deck tier exists yet.
    bind = op.get_bind()
    for (raw_user_id,) in bind.execute(sa.text("select user_id from users")):
        SqlBrowserIndexRepository(bind).rebuild_user(  # type: ignore[arg-type]
            UUID(str(raw_user_id))
        )


def _downgrade_browser_cards() -> None:
    with op.batch_alter_table("browser_cards") as batch:
        batch.drop_constraint("ck_browser_cards_importance_tier", type_="check")
        batch.drop_constraint("ck_browser_cards_importance_source", type_="check")
        batch.add_column(
            sa.Column(
                "priority",
                sa.Integer(),
                nullable=False,
                server_default="3",
            )
        )
        batch.alter_column(
            "importance_avg",
            new_column_name="priority_avg",
            existing_type=sa.Float(),
            existing_nullable=False,
            existing_server_default="2",
            server_default="3",
        )
        batch.alter_column(
            "importance_breakdown",
            new_column_name="priority_breakdown",
            existing_type=sa.JSON(),
            existing_nullable=False,
            existing_server_default=sa.text("'[]'"),
        )
        batch.drop_column("importance_tier")
        batch.drop_column("importance_source")


def upgrade() -> None:
    _create_importance_labels()
    _seed_importance_labels()
    op.drop_table("priority_labels")

    _add_note_importance()

    _create_card_importance()
    op.drop_table("card_priorities")

    _upgrade_decks()
    _upgrade_browser_cards()

    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    _downgrade_browser_cards()
    _downgrade_decks()

    _create_card_priorities()
    op.drop_table("card_importance")

    _create_priority_labels()
    op.drop_table("importance_labels")

    _drop_note_importance()

    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
