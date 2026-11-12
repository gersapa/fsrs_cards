"""Multiple Choice choice fields 1-12 and the six-field built-in.

Revision ID: 0043_mc_twelve_choices
Revises: 0042_external_backup_reminders
Create Date: 2026-11-12
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.content.mappers import (
    fields_envelope,
    fields_values,
)
from fsrs_cards_api.modules.content.hashing import note_content_hash

revision: str = "0043_mc_twelve_choices"
down_revision: str | None = "0042_external_backup_reminders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 41
PREVIOUS_SCHEMA_VERSION = 40

MULTIPLE_CHOICE_ID = UUID("00000000-0000-4000-8000-000000000004")
REMOVED_CHOICES = ("choice_7", "choice_8")
MAX_OPTION_POSITION = 11
LEGACY_MAX_OPTION_POSITION = 7

note_types = sa.table(
    "note_types",
    sa.column("note_type_id", sa.Uuid(as_uuid=True)),
    sa.column("key", sa.String),
)
note_type_fields = sa.table(
    "note_type_fields",
    sa.column("note_type_id", sa.Uuid(as_uuid=True)),
    sa.column("ordinal", sa.Integer),
    sa.column("name", sa.String),
    sa.column("field_type", sa.String),
    sa.column("required", sa.Boolean),
    sa.column("description", sa.Text),
    sa.column("font_name", sa.String),
    sa.column("font_size", sa.Integer),
    sa.column("html_editor", sa.Boolean),
    sa.column("rtl", sa.Boolean),
    sa.column("collapsed", sa.Boolean),
    sa.column("exclude_from_search", sa.Boolean),
)
card_templates = sa.table(
    "card_templates",
    sa.column("template_id", sa.Uuid(as_uuid=True)),
    sa.column("note_type_id", sa.Uuid(as_uuid=True)),
    sa.column("render", sa.JSON),
)
notes = sa.table(
    "notes",
    sa.column("note_id", sa.Uuid(as_uuid=True)),
    sa.column("user_id", sa.Uuid(as_uuid=True)),
    sa.column("note_type_id", sa.Uuid(as_uuid=True)),
    sa.column("fields", sa.JSON),
    sa.column("content_hash", sa.String),
    sa.column("revision", sa.Integer),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
note_options = sa.table(
    "note_options",
    sa.column("note_id", sa.Uuid(as_uuid=True)),
    sa.column("position", sa.Integer),
)
note_tags = sa.table(
    "note_tags",
    sa.column("note_id", sa.Uuid(as_uuid=True)),
    sa.column("tag_id", sa.Uuid(as_uuid=True)),
    sa.column("user_id", sa.Uuid(as_uuid=True)),
)
tags = sa.table(
    "tags",
    sa.column("tag_id", sa.Uuid(as_uuid=True)),
    sa.column("user_id", sa.Uuid(as_uuid=True)),
    sa.column("name", sa.String),
)
retrieval_documents = sa.table(
    "retrieval_documents",
    sa.column("note_id", sa.Uuid(as_uuid=True)),
    sa.column("user_id", sa.Uuid(as_uuid=True)),
)


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def _set_position_checks(limit: int) -> None:
    """Rewrite both option-position checks for SQLite and PostgreSQL."""
    bind = op.get_bind()
    checks = (
        (
            "note_options",
            "ck_note_options_position",
            f"position >= 0 AND position <= {limit}",
        ),
        (
            "card_presentation_options",
            "ck_card_presentation_options_display_position",
            f"display_position >= 0 AND display_position <= {limit}",
        ),
    )
    if bind.dialect.name == "sqlite":
        for table, name, condition in checks:
            with op.batch_alter_table(table, recreate="always") as batch:
                batch.drop_constraint(name, type_="check")
                batch.create_check_constraint(name, condition)
        return
    for table, name, condition in checks:
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, condition)


def _rewrite_template_markers(choice_count: int) -> None:
    rows = (
        op.get_bind()
        .execute(
            sa.select(card_templates.c.template_id, card_templates.c.render).where(
                card_templates.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .mappings()
        .all()
    )
    for row in rows:
        render = dict(row["render"] or {})
        if render.get("kind") != "multiple_choice":
            continue
        render["choice_fields"] = [
            f"choice_{index}" for index in range(1, choice_count + 1)
        ]
        op.get_bind().execute(
            sa.update(card_templates)
            .where(card_templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def _compact_field_ordinals() -> None:
    bind = op.get_bind()
    rows = (
        bind.execute(
            sa.select(note_type_fields.c.ordinal)
            .where(note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID)
            .order_by(note_type_fields.c.ordinal)
        )
        .scalars()
        .all()
    )
    for index, ordinal in enumerate(rows):
        if ordinal == index:
            continue
        bind.execute(
            sa.update(note_type_fields)
            .where(
                note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID,
                note_type_fields.c.ordinal == ordinal,
            )
            .values(ordinal=index)
        )


def _clean_builtin_notes() -> None:
    bind = op.get_bind()
    key_row = bind.execute(
        sa.select(note_types.c.key).where(
            note_types.c.note_type_id == MULTIPLE_CHOICE_ID
        )
    ).first()
    note_type_key = str(key_row[0]) if key_row is not None else "multiple_choice"

    note_ids = (
        bind.execute(
            sa.select(notes.c.note_id).where(
                notes.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .scalars()
        .all()
    )
    if note_ids:
        bind.execute(
            sa.delete(note_options).where(
                note_options.c.note_id.in_(note_ids),
                note_options.c.position.in_([6, 7]),
            )
        )
        if sa.inspect(bind).has_table("retrieval_documents"):
            bind.execute(
                sa.delete(retrieval_documents).where(
                    retrieval_documents.c.note_id.in_(note_ids)
                )
            )

    rows = (
        bind.execute(
            sa.select(
                notes.c.note_id,
                notes.c.user_id,
                notes.c.fields,
                notes.c.content_hash,
                notes.c.revision,
            ).where(notes.c.note_type_id == MULTIPLE_CHOICE_ID)
        )
        .mappings()
        .all()
    )
    rebuilt: dict[UUID, list[UUID]] = {}
    for row in rows:
        values = fields_values(row["fields"])
        changed = any(name in values for name in REMOVED_CHOICES)
        for name in REMOVED_CHOICES:
            values.pop(name, None)

        correct = [
            letter.strip().lower()
            for letter in str(values.get("correct", "")).split(",")
            if letter.strip()
        ]
        retained = [letter for letter in correct if letter in "abcdef"]
        if retained != correct:
            changed = True
            values["correct"] = ",".join(sorted(set(retained)))

        if not changed:
            continue
        tag_names = (
            bind.execute(
                sa.select(tags.c.name)
                .select_from(
                    note_tags.join(
                        tags,
                        sa.and_(
                            tags.c.tag_id == note_tags.c.tag_id,
                            tags.c.user_id == note_tags.c.user_id,
                        ),
                    )
                )
                .where(
                    note_tags.c.note_id == row["note_id"],
                    note_tags.c.user_id == row["user_id"],
                )
            )
            .scalars()
            .all()
        )
        content_hash = note_content_hash(note_type_key, values, tag_names)
        revision = int(row["revision"]) + (
            1 if content_hash != row["content_hash"] else 0
        )
        bind.execute(
            sa.update(notes)
            .where(notes.c.note_id == row["note_id"])
            .values(
                fields=fields_envelope(values),
                content_hash=content_hash,
                revision=revision,
                updated_at=sa.func.current_timestamp(),
            )
        )
        rebuilt.setdefault(row["user_id"], []).append(row["note_id"])

    if rebuilt:
        session = Session(bind=bind)
        index = SqlBrowserIndexRepository(session)
        for user_id, ids in rebuilt.items():
            index.sync_notes(user_id, ids)


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.delete(note_type_fields).where(
            note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID,
            note_type_fields.c.name.in_(REMOVED_CHOICES),
        )
    )
    _compact_field_ordinals()
    _rewrite_template_markers(6)
    _clean_builtin_notes()
    _set_position_checks(MAX_OPTION_POSITION)
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    bind = op.get_bind()
    # Rows above the old bounds must go before the checks can be restored.
    bind.execute(
        sa.delete(note_options).where(note_options.c.position > LEGACY_MAX_OPTION_POSITION)
    )
    op.execute(
        sa.text(
            "DELETE FROM card_presentation_options "
            "WHERE display_position > :limit"
        ).bindparams(limit=LEGACY_MAX_OPTION_POSITION)
    )
    _set_position_checks(LEGACY_MAX_OPTION_POSITION)

    existing = set(
        bind.execute(
            sa.select(note_type_fields.c.name).where(
                note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .scalars()
        .all()
    )
    # Restore the old field order: front, choice_1…6, choice_7/8, correct,
    # explanation. Shift the two trailing fields down first.
    ordered = (
        bind.execute(
            sa.select(note_type_fields.c.ordinal, note_type_fields.c.name)
            .where(note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID)
            .order_by(note_type_fields.c.ordinal.desc())
        )
        .mappings()
        .all()
    )
    for row in ordered:
        if row["name"] in ("correct", "explanation"):
            bind.execute(
                sa.update(note_type_fields)
                .where(
                    note_type_fields.c.note_type_id == MULTIPLE_CHOICE_ID,
                    note_type_fields.c.ordinal == row["ordinal"],
                )
                .values(ordinal=row["ordinal"] + 2)
            )
    for ordinal, name in ((7, "choice_7"), (8, "choice_8")):
        if name in existing:
            continue
        bind.execute(
            sa.insert(note_type_fields).values(
                note_type_id=MULTIPLE_CHOICE_ID,
                ordinal=ordinal,
                name=name,
                field_type="text",
                required=False,
                description=None,
                font_name=None,
                font_size=None,
                html_editor=False,
                rtl=False,
                collapsed=False,
                exclude_from_search=False,
            )
        )
    _rewrite_template_markers(8)
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
