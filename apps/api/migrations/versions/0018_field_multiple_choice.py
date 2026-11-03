"""Field-based Multiple Choice and multi-select presentations.

Revision ID: 0018_field_multiple_choice
Revises: 0017_review_rating_keys
Create Date: 2026-11-03
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0018_field_multiple_choice"
down_revision: str | None = "0017_review_rating_keys"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 18

MULTIPLE_CHOICE_ID = UUID("00000000-0000-4000-8000-000000000004")
CHOICE_NAMES = tuple(f"choice_{index}" for index in range(1, 9))
CORRECT_NAME = "correct"


def _tables() -> dict[str, Any]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("sort_field_ordinal", sa.Integer()),
            sa.column("updated_at", sa.DateTime(timezone=True)),
            sa.column("allows_multiple_correct", sa.Boolean()),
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
            sa.column("render", sa.JSON()),
        ),
        "notes": sa.table(
            "notes",
            sa.column("note_id", sa.Uuid()),
            sa.column("user_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("fields", sa.JSON()),
        ),
        "options": sa.table(
            "note_options",
            sa.column("user_id", sa.Uuid()),
            sa.column("note_id", sa.Uuid()),
            sa.column("position", sa.Integer()),
            sa.column("text", sa.String()),
            sa.column("is_correct", sa.Boolean()),
            sa.column("deleted_at", sa.DateTime(timezone=True)),
        ),
        "prefs": sa.table(
            "note_type_user_prefs",
            sa.column("user_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("allows_multiple_correct", sa.Boolean()),
            sa.column("hidden", sa.Boolean()),
            sa.column("updated_at", sa.DateTime(timezone=True)),
        ),
    }


def _convert_multiple_choice() -> None:
    bind = op.get_bind()
    tables = _tables()
    fields_table = tables["fields"]
    existing_fields = bind.execute(
        sa.select(fields_table).where(
            fields_table.c.note_type_id == MULTIPLE_CHOICE_ID
        )
    ).mappings().all()
    names = {str(row["name"]) for row in existing_fields}
    if "prompt" not in names:
        # A fresh library already seeded the field-based shape in 0003.
        return

    bind.execute(
        sa.update(fields_table)
        .where(
            fields_table.c.note_type_id == MULTIPLE_CHOICE_ID,
            fields_table.c.name == "prompt",
        )
        .values(name="front", required=True)
    )
    next_ordinal = max((int(row["ordinal"]) for row in existing_fields), default=0) + 1
    for name in CHOICE_NAMES:
        if name in names:
            continue
        bind.execute(
            sa.insert(fields_table).values(
                note_type_id=MULTIPLE_CHOICE_ID,
                ordinal=next_ordinal,
                name=name,
                field_type="text",
                required=name in {"choice_1", "choice_2"},
                description=None,
                font_name=None,
                font_size=None,
                html_editor=False,
                rtl=False,
                collapsed=False,
                exclude_from_search=False,
            )
        )
        next_ordinal += 1
    if CORRECT_NAME not in names:
        bind.execute(
            sa.insert(fields_table).values(
                note_type_id=MULTIPLE_CHOICE_ID,
                ordinal=next_ordinal,
                name=CORRECT_NAME,
                field_type="text",
                required=False,
                description=None,
                font_name=None,
                font_size=None,
                html_editor=False,
                rtl=False,
                collapsed=True,
                exclude_from_search=True,
            )
        )

    templates = tables["templates"]
    for row in bind.execute(
        sa.select(templates).where(
            templates.c.note_type_id == MULTIPLE_CHOICE_ID
        )
    ).mappings():
        render = dict(row["render"] or {})
        if render.get("kind") != "multiple_choice":
            continue
        render["question"] = str(render.get("question", "{{prompt}}")).replace(
            "{{prompt}}", "{{front}}"
        )
        render["choice_fields"] = list(CHOICE_NAMES)
        render["correct_field"] = CORRECT_NAME
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )

    notes = tables["notes"]
    options = tables["options"]
    multi_correct_users: set[UUID] = set()
    for note in bind.execute(
        sa.select(notes).where(notes.c.note_type_id == MULTIPLE_CHOICE_ID)
    ).mappings():
        envelope = dict(note["fields"] or {})
        values = dict(envelope.get("values", {}))
        if "front" not in values:
            values["front"] = values.pop("prompt", "")
        else:
            values.pop("prompt", None)
        letters: list[str] = []
        for option in bind.execute(
            sa.select(options)
            .where(
                options.c.user_id == note["user_id"],
                options.c.note_id == note["note_id"],
                options.c.deleted_at.is_(None),
            )
            .order_by(options.c.position)
        ).mappings():
            position = int(option["position"])
            if position > 7:
                continue
            field = f"choice_{position + 1}"
            if not str(values.get(field, "")).strip():
                values[field] = str(option["text"])
            if option["is_correct"]:
                letters.append(chr(ord("a") + position))
        if letters:
            if not str(values.get(CORRECT_NAME, "")).strip():
                values[CORRECT_NAME] = ",".join(letters)
            if len(letters) > 1:
                multi_correct_users.add(UUID(str(note["user_id"])))
        for field in CHOICE_NAMES:
            values.setdefault(field, "")
        values.setdefault(CORRECT_NAME, "")
        envelope["values"] = values
        bind.execute(
            sa.update(notes)
            .where(notes.c.note_id == note["note_id"])
            .values(fields=envelope)
        )

    now = datetime.now(UTC)
    prefs = tables["prefs"]
    for user_id in multi_correct_users:
        existing = bind.execute(
            sa.select(prefs.c.user_id).where(
                prefs.c.user_id == user_id,
                prefs.c.note_type_id == MULTIPLE_CHOICE_ID,
            )
        ).first()
        if existing is None:
            bind.execute(
                sa.insert(prefs).values(
                    user_id=user_id,
                    note_type_id=MULTIPLE_CHOICE_ID,
                    allows_multiple_correct=True,
                    hidden=False,
                    updated_at=now,
                )
            )
        else:
            bind.execute(
                sa.update(prefs)
                .where(
                    prefs.c.user_id == user_id,
                    prefs.c.note_type_id == MULTIPLE_CHOICE_ID,
                )
                .values(allows_multiple_correct=True, updated_at=now)
            )


def upgrade() -> None:
    op.add_column(
        "note_types",
        sa.Column(
            "allows_multiple_correct",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "note_type_user_prefs",
        sa.Column("allows_multiple_correct", sa.Boolean(), nullable=True),
    )
    op.add_column(
        "card_presentation_options",
        sa.Column(
            "selected",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )

    # Preserve every completed single-selection presentation in the set model.
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT presentation_id, selected_option_id FROM card_presentations "
            "WHERE selected_option_id IS NOT NULL"
        )
    ).all()
    for presentation_id, option_id in rows:
        bind.execute(
            sa.text(
                "UPDATE card_presentation_options SET selected = :selected "
                "WHERE presentation_id = :presentation_id "
                "AND option_id = :option_id"
            ),
            {
                "selected": True,
                "presentation_id": presentation_id,
                "option_id": option_id,
            },
        )

    _convert_multiple_choice()
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    tables = _tables()
    notes = tables["notes"]
    fields_table = tables["fields"]
    templates = tables["templates"]

    # Restore the single prompt field for the built-in Multiple Choice type.
    rows = bind.execute(
        sa.select(fields_table).where(
            fields_table.c.note_type_id == MULTIPLE_CHOICE_ID
        )
    ).mappings().all()
    names = {str(row["name"]) for row in rows}
    if "front" in names:
        bind.execute(
            sa.update(fields_table)
            .where(
                fields_table.c.note_type_id == MULTIPLE_CHOICE_ID,
                fields_table.c.name == "front",
            )
            .values(name="prompt", required=True)
        )
        bind.execute(
            sa.delete(fields_table).where(
                fields_table.c.note_type_id == MULTIPLE_CHOICE_ID,
                fields_table.c.name.in_((*CHOICE_NAMES, CORRECT_NAME)),
            )
        )
        for row in bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        ).mappings():
            render = dict(row["render"] or {})
            if render.get("kind") != "multiple_choice":
                continue
            render["question"] = str(render.get("question", "{{front}}")).replace(
                "{{front}}", "{{prompt}}"
            )
            render.pop("choice_fields", None)
            render.pop("correct_field", None)
            bind.execute(
                sa.update(templates)
                .where(templates.c.template_id == row["template_id"])
                .values(render=render)
            )
        for note in bind.execute(
            sa.select(notes).where(notes.c.note_type_id == MULTIPLE_CHOICE_ID)
        ).mappings():
            envelope = dict(note["fields"] or {})
            values = dict(envelope.get("values", {}))
            values["prompt"] = values.pop("front", "")
            for name in (*CHOICE_NAMES, CORRECT_NAME):
                values.pop(name, None)
            envelope["values"] = values
            bind.execute(
                sa.update(notes)
                .where(notes.c.note_id == note["note_id"])
                .values(fields=envelope)
            )

    op.drop_column("card_presentation_options", "selected")
    op.drop_column("note_type_user_prefs", "allows_multiple_correct")
    op.drop_column("note_types", "allows_multiple_correct")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=17
        )
    )
