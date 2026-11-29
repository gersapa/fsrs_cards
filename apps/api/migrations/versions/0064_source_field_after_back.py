"""Give every built-in note type a source field and show it after the back.

Revision ID: 0064_source_field_after_back
Revises: 0063_card_definition_active_unique
Create Date: 2026-11-29

The added field is empty for existing notes. Only the shared built-in rows are
rewritten; a user-materialized or custom copy keeps its own fields and
templates.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID,
    BASIC_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    BUILTIN_NOTE_TYPES,
    CLOZE_NOTE_TYPE_ID,
    IMAGE_OCCLUSION_NOTE_TYPE_ID,
    MULTIPLE_CHOICE_NOTE_TYPE_ID,
    SOURCE_FIELD,
    UWORLD_TESTS_TEMPLATE_ID,
)

revision: str = "0064_source_field_after_back"
down_revision: str | None = "0063_card_definition_active_unique"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 62
PREVIOUS_SCHEMA_VERSION = 61

BUILTINS_BY_ID = {note_type.id: note_type for note_type in BUILTIN_NOTE_TYPES}
SOURCE_FIELD_NEW_IDS = (
    BASIC_REVERSED_NOTE_TYPE_ID,
    BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    CLOZE_NOTE_TYPE_ID,
    MULTIPLE_CHOICE_NOTE_TYPE_ID,
    IMAGE_OCCLUSION_NOTE_TYPE_ID,
)
UWORLD_TESTS_BACK_BEFORE = """{{question_id}}
{{front}}
{{stem_media}}
{{choices}}
Correct answer(s): {{correct_answers}}
Explanation:
{{explanation}}
{{explanation_media}}
{{user_notes}}
{{agent_notes}}
{{source}}
{{question_id}}"""
SOURCE_SUFFIX = "\n\n{{source}}"


def _tables() -> dict[str, Any]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("user_id", sa.Uuid()),
        ),
        "fields": sa.table(
            "note_type_fields",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("ordinal", sa.Integer()),
            sa.column("name", sa.String()),
            sa.column("field_type", sa.String()),
            sa.column("required", sa.Boolean()),
            sa.column("description", sa.Text()),
            sa.column("font_name", sa.String()),
            sa.column("font_size", sa.Integer()),
            sa.column("html_editor", sa.Boolean()),
            sa.column("rtl", sa.Boolean()),
            sa.column("collapsed", sa.Boolean()),
            sa.column("exclude_from_search", sa.Boolean()),
        ),
        "templates": sa.table(
            "card_templates",
            sa.column("template_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("key", sa.String()),
            sa.column("name", sa.String()),
            sa.column("ordinal", sa.Integer()),
            sa.column("render", sa.JSON()),
        ),
    }


def _field_values(field: Any) -> dict[str, Any]:
    return {
        "name": field.name,
        "field_type": field.field_type,
        "required": field.required,
        "description": field.description,
        "font_name": field.font_name,
        "font_size": field.font_size,
        "html_editor": field.html_editor,
        "rtl": field.rtl,
        "collapsed": field.collapsed,
        "exclude_from_search": field.exclude_from_search,
    }


def _shared_builtin_ids(bind: sa.Connection) -> set[UUID]:
    note_types = _tables()["note_types"]
    return {
        row["note_type_id"]
        for row in bind.execute(
            sa.select(note_types.c.note_type_id).where(
                note_types.c.note_type_id.in_(tuple(BUILTINS_BY_ID)),
                note_types.c.user_id.is_(None),
            )
        ).mappings()
    }


def _add_source_fields(bind: sa.Connection, ids: set[UUID]) -> None:
    fields = _tables()["fields"]
    for note_type_id in ids:
        builtin = BUILTINS_BY_ID[note_type_id]
        source = next(
            (field for field in builtin.fields if field.name == SOURCE_FIELD),
            None,
        )
        if source is None:
            continue
        existing = bind.execute(
            sa.select(fields.c.name).where(
                fields.c.note_type_id == note_type_id,
                fields.c.name == SOURCE_FIELD,
            )
        ).first()
        if existing is not None:
            continue
        # Keep source at its built-in ordinal so positional note-type
        # conversion still lines up (notably Basic (optional reversed card),
        # whose add_reverse field moves one slot down).
        source_ordinal = next(
            index
            for index, field in enumerate(builtin.fields)
            if field.name == SOURCE_FIELD
        )
        later = (
            bind.execute(
                sa.select(fields.c.ordinal)
                .where(
                    fields.c.note_type_id == note_type_id,
                    fields.c.ordinal >= source_ordinal,
                )
                .order_by(fields.c.ordinal.desc())
            )
            .scalars()
            .all()
        )
        for ordinal in later:
            bind.execute(
                fields.update()
                .where(
                    fields.c.note_type_id == note_type_id,
                    fields.c.ordinal == ordinal,
                )
                .values(ordinal=ordinal + 1)
            )
        bind.execute(
            fields.insert().values(
                note_type_id=note_type_id,
                ordinal=source_ordinal,
                **_field_values(source),
            )
        )


def _sync_templates(bind: sa.Connection, ids: set[UUID]) -> None:
    templates = _tables()["templates"]
    for note_type_id in ids:
        builtin = BUILTINS_BY_ID[note_type_id]
        for template in builtin.templates:
            existing = bind.execute(
                sa.select(templates.c.render).where(
                    templates.c.template_id == template.id,
                    templates.c.note_type_id == note_type_id,
                )
            ).first()
            if existing is None:
                continue
            bind.execute(
                templates.update()
                .where(templates.c.template_id == template.id)
                .values(
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=template.render,
                )
            )


def _strip_source_suffix(bind: sa.Connection, ids: set[UUID]) -> None:
    templates = _tables()["templates"]
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id.in_(tuple(ids))
            )
        )
        .mappings()
        .all()
    ):
        render = dict(row["render"] or {})
        answer = render.get("answer")
        if not isinstance(answer, str) or not answer.endswith(SOURCE_SUFFIX):
            continue
        render["answer"] = answer[: -len(SOURCE_SUFFIX)]
        bind.execute(
            templates.update()
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def _remove_source_fields(bind: sa.Connection, ids: set[UUID]) -> None:
    fields = _tables()["fields"]
    for note_type_id in SOURCE_FIELD_NEW_IDS:
        if note_type_id not in ids:
            continue
        existing = bind.execute(
            sa.select(fields.c.name).where(
                fields.c.note_type_id == note_type_id,
                fields.c.name == SOURCE_FIELD,
            )
        ).first()
        if existing is None:
            continue
        builtin = BUILTINS_BY_ID[note_type_id]
        source_ordinal = next(
            index
            for index, field in enumerate(builtin.fields)
            if field.name == SOURCE_FIELD
        )
        bind.execute(
            fields.delete().where(
                fields.c.note_type_id == note_type_id,
                fields.c.name == SOURCE_FIELD,
            )
        )
        later = (
            bind.execute(
                sa.select(fields.c.ordinal)
                .where(
                    fields.c.note_type_id == note_type_id,
                    fields.c.ordinal > source_ordinal,
                )
                .order_by(fields.c.ordinal)
            )
            .scalars()
            .all()
        )
        for ordinal in later:
            bind.execute(
                fields.update()
                .where(
                    fields.c.note_type_id == note_type_id,
                    fields.c.ordinal == ordinal,
                )
                .values(ordinal=ordinal - 1)
            )


def _restore_uworld_tests(bind: sa.Connection) -> None:
    templates = _tables()["templates"]
    row = (
        bind.execute(
            sa.select(templates.c.render).where(
                templates.c.template_id == UWORLD_TESTS_TEMPLATE_ID
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        return
    render = dict(row["render"] or {})
    if render.get("answer") != UWORLD_TESTS_BACK_BEFORE:
        render["answer"] = UWORLD_TESTS_BACK_BEFORE
        bind.execute(
            templates.update()
            .where(templates.c.template_id == UWORLD_TESTS_TEMPLATE_ID)
            .values(render=render)
        )


def upgrade() -> None:
    bind = op.get_bind()
    ids = _shared_builtin_ids(bind)
    _add_source_fields(bind, ids)
    _sync_templates(bind, ids)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    ids = _shared_builtin_ids(bind)
    _strip_source_suffix(bind, ids)
    _restore_uworld_tests(bind)
    _remove_source_fields(bind, ids)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
