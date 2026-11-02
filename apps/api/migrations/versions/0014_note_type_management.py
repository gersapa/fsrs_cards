"""Per-user note-type management: renames, LaTeX options, and custom types.

Built-in note types stay shared rows (``note_types.user_id`` is NULL); each
profile stores its renames, LaTeX options, and hidden flags in
``note_type_user_prefs``. Custom note types are ordinary ``note_types`` rows
owned by their profile. Two Anki-style defaults are seeded: Basic (optional
reversed card) and Basic (type in the answer).

Revision ID: 0014_note_type_management
Revises: 0013_retention_options
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    BUILTIN_NOTE_TYPES,
    NOTE_TYPE_SCHEMA_VERSION,
)

revision: str = "0014_note_type_management"
down_revision: str | None = "0013_retention_options"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 14

NEW_NOTE_TYPE_IDS = (
    BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
)


def upgrade() -> None:
    op.add_column("note_types", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.add_column("note_types", sa.Column("latex_header", sa.Text(), nullable=True))
    op.add_column("note_types", sa.Column("latex_footer", sa.Text(), nullable=True))
    op.add_column(
        "note_types",
        sa.Column(
            "latex_svg",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )

    op.create_table(
        "note_type_user_prefs",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("note_type_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=True),
        sa.Column("latex_header", sa.Text(), nullable=True),
        sa.Column("latex_footer", sa.Text(), nullable=True),
        sa.Column("latex_svg", sa.Boolean(), nullable=True),
        sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_note_type_user_prefs_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["note_type_id"],
            ["note_types.note_type_id"],
            name="fk_note_type_user_prefs_note_type_id_note_types",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "note_type_id", name="pk_note_type_user_prefs"),
    )

    _seed_new_builtin_note_types()
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def _seed_new_builtin_note_types() -> None:
    """Add the two new defaults and store the default LaTeX header and footer."""
    now = datetime.now(UTC)
    note_type_table = sa.table(
        "note_types",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("key", sa.String()),
        sa.column("name", sa.String()),
        sa.column("schema_version", sa.Integer()),
        sa.column("latex_header", sa.Text()),
        sa.column("latex_footer", sa.Text()),
        sa.column("latex_svg", sa.Boolean()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    field_table = sa.table(
        "note_type_fields",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("ordinal", sa.Integer()),
        sa.column("name", sa.String()),
        sa.column("field_type", sa.String()),
        sa.column("required", sa.Boolean()),
    )
    template_table = sa.table(
        "card_templates",
        sa.column("template_id", sa.Uuid()),
        sa.column("note_type_id", sa.Uuid()),
        sa.column("key", sa.String()),
        sa.column("name", sa.String()),
        sa.column("ordinal", sa.Integer()),
        sa.column("render", sa.JSON()),
    )

    # Every existing built-in row gets the default LaTeX header/footer so the
    # Options window has something to show and edit.
    for note_type in BUILTIN_NOTE_TYPES:
        op.execute(
            sa.text(
                "UPDATE note_types SET latex_header = :header, "
                "latex_footer = :footer, latex_svg = :svg "
                "WHERE note_type_id = :note_type_id"
            ).bindparams(
                header=note_type.latex_header,
                footer=note_type.latex_footer,
                svg=note_type.latex_svg,
                note_type_id=note_type.id,
            )
        )

    # A library created from scratch seeds the current built-in set in 0003,
    # so only insert the types this revision introduces when they are missing.
    existing_keys = {
        row[0] for row in op.get_bind().execute(sa.text("SELECT key FROM note_types"))
    }
    new_types = [
        entry
        for entry in BUILTIN_NOTE_TYPES
        if entry.id in NEW_NOTE_TYPE_IDS and entry.key not in existing_keys
    ]
    if not new_types:
        return
    op.bulk_insert(
        note_type_table,
        [
            {
                "note_type_id": note_type.id,
                "key": note_type.key,
                "name": note_type.name,
                "schema_version": NOTE_TYPE_SCHEMA_VERSION,
                "latex_header": note_type.latex_header,
                "latex_footer": note_type.latex_footer,
                "latex_svg": note_type.latex_svg,
                "created_at": now,
                "updated_at": now,
            }
            for note_type in new_types
        ],
    )
    op.bulk_insert(
        field_table,
        [
            {
                "note_type_id": note_type.id,
                "ordinal": ordinal,
                "name": field.name,
                "field_type": field.field_type,
                "required": field.required,
            }
            for note_type in new_types
            for ordinal, field in enumerate(note_type.fields)
        ],
    )
    op.bulk_insert(
        template_table,
        [
            {
                "template_id": template.id,
                "note_type_id": note_type.id,
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": template.render,
            }
            for note_type in new_types
            for template in note_type.templates
        ],
    )


def downgrade() -> None:
    bind = op.get_bind()
    for note_type_id in NEW_NOTE_TYPE_IDS:
        # A `text()` bind carries no type, so name it explicitly: SQLite stores
        # the UUID as 32-character hex and PostgreSQL as `uuid`.
        type_id = sa.bindparam("id", value=note_type_id, type_=sa.Uuid(as_uuid=True))
        # Downgrade is destructive: drop notes authored with the new defaults
        # and their card definitions before removing the note type itself.
        note_ids = [
            row[0]
            for row in bind.execute(
                sa.text("SELECT note_id FROM notes WHERE note_type_id = :id").bindparams(type_id)
            )
        ]
        for note_id in note_ids:
            card_ids = [
                row[0]
                for row in bind.execute(
                    sa.text(
                        "SELECT fsrs_card_id FROM card_definitions WHERE note_id = :note_id"
                    ).bindparams(note_id=note_id)
                )
            ]
            bind.execute(
                sa.text("DELETE FROM card_definitions WHERE note_id = :note_id").bindparams(
                    note_id=note_id
                )
            )
            for card_id in card_ids:
                # Deleting notes without their FSRS cards would leave orphan
                # cards that survive a later upgrade, so remove the card and
                # every app-owned row that points at it. The card definitions
                # go first because they reference `cards`.
                for table in (
                    "review_logs",
                    "card_suspensions",
                    "card_flags",
                    "card_burials",
                    "card_priorities",
                ):
                    bind.execute(
                        sa.text(f"DELETE FROM {table} WHERE card_id = :card_id").bindparams(
                            card_id=card_id
                        )
                    )
                bind.execute(
                    sa.text("DELETE FROM cards WHERE card_id = :card_id").bindparams(
                        card_id=card_id
                    )
                )
            bind.execute(
                sa.text("DELETE FROM note_options WHERE note_id = :note_id").bindparams(
                    note_id=note_id
                )
            )
            bind.execute(
                sa.text("DELETE FROM notes WHERE note_id = :note_id").bindparams(
                    note_id=note_id
                )
            )
        bind.execute(
            sa.text("DELETE FROM card_templates WHERE note_type_id = :id").bindparams(type_id)
        )
        bind.execute(
            sa.text("DELETE FROM note_type_fields WHERE note_type_id = :id").bindparams(type_id)
        )
        bind.execute(
            sa.text("DELETE FROM note_types WHERE note_type_id = :id").bindparams(type_id)
        )

    op.drop_table("note_type_user_prefs")
    # A plain column drop needs no table rewrite on SQLite 3.35+ (or on
    # PostgreSQL). Batch mode cannot be used here: `note_types` is referenced by
    # `notes`, `card_templates`, and `note_type_fields`, so recreating it with
    # foreign keys enforced fails as soon as any child row exists.
    op.drop_column("note_types", "latex_svg")
    op.drop_column("note_types", "latex_footer")
    op.drop_column("note_types", "latex_header")
    op.drop_column("note_types", "user_id")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 13"))
