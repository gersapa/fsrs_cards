"""Remove the deck/subtree default importance tier.

Revision ID: 0059_remove_deck_default_importance
Revises: 0058_promote_builtin_note_types
Create Date: 2026-11-26

Importance now resolves as explicit card tier > explicit note tier > c. The
``decks.default_importance_tier`` column and its check are dropped, and the
derived browser projection is rebuilt per user so rows previously sourced from
a deck become ``card``/``note``/``default`` before the source check is
narrowed to those three values.

The downgrade restores an empty nullable column and widens the source check
back to include ``deck``; the old deck defaults are not recoverable.
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)

revision: str = "0059_remove_deck_default_importance"
down_revision: str | None = "0058_promote_builtin_note_types"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 57
PREVIOUS_SCHEMA_VERSION = 56

NEW_SOURCE_CHECK = "importance_source IN ('card', 'note', 'default')"
OLD_SOURCE_CHECK = "importance_source IN ('card', 'note', 'deck', 'default')"
DECK_DEFAULT_CHECK = (
    "default_importance_tier IS NULL OR "
    "(default_importance_tier >= 1 AND default_importance_tier <= 3)"
)


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _drop_deck_default_column() -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("decks") as batch:
            batch.drop_constraint(
                "ck_decks_default_importance_tier",
                type_="check",
            )
            batch.drop_column("default_importance_tier")
    else:
        op.drop_constraint(
            "ck_decks_default_importance_tier",
            "decks",
            type_="check",
        )
        op.drop_column("decks", "default_importance_tier")


def _add_deck_default_column() -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("decks") as batch:
            batch.add_column(
                sa.Column("default_importance_tier", sa.Integer(), nullable=True)
            )
            batch.create_check_constraint(
                "ck_decks_default_importance_tier",
                DECK_DEFAULT_CHECK,
            )
    else:
        op.add_column(
            "decks",
            sa.Column("default_importance_tier", sa.Integer(), nullable=True),
        )
        op.create_check_constraint(
            "ck_decks_default_importance_tier",
            "decks",
            DECK_DEFAULT_CHECK,
        )


def _replace_browser_source_check(expression: str) -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("browser_cards") as batch:
            batch.drop_constraint(
                "ck_browser_cards_importance_source",
                type_="check",
            )
            batch.create_check_constraint(
                "ck_browser_cards_importance_source",
                expression,
            )
    else:
        op.drop_constraint(
            "ck_browser_cards_importance_source",
            "browser_cards",
            type_="check",
        )
        op.create_check_constraint(
            "ck_browser_cards_importance_source",
            "browser_cards",
            expression,
        )


def _rebuild_browser_projection() -> None:
    bind = op.get_bind()
    for (raw_user_id,) in bind.execute(sa.text("select user_id from users")):
        SqlBrowserIndexRepository(bind).rebuild_user(  # type: ignore[arg-type]
            UUID(str(raw_user_id))
        )


def upgrade() -> None:
    _drop_deck_default_column()
    # Old rows may still carry source ``deck``; rebuild before narrowing.
    _rebuild_browser_projection()
    _replace_browser_source_check(NEW_SOURCE_CHECK)
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    _replace_browser_source_check(OLD_SOURCE_CHECK)
    _add_deck_default_column()
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
