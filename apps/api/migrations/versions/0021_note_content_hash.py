"""Canonical note content hashes and master revision numbers.

Revision ID: 0021_note_content_hash
Revises: 0020_note_guid
Create Date: 2026-11-03
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.hashing import note_content_hash

revision: str = "0021_note_content_hash"
down_revision: str | None = "0020_note_guid"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 21


def _tables() -> dict[str, Any]:
    return {
        "notes": sa.table(
            "notes",
            sa.column("note_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("fields", sa.JSON()),
            sa.column("content_hash", sa.String(64)),
            sa.column("revision", sa.Integer()),
        ),
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("key", sa.String()),
        ),
        "note_tags": sa.table(
            "note_tags",
            sa.column("note_id", sa.Uuid()),
            sa.column("tag_id", sa.Uuid()),
        ),
        "tags": sa.table(
            "tags",
            sa.column("tag_id", sa.Uuid()),
            sa.column("name", sa.String()),
        ),
    }


def _field_values(raw: Any) -> dict[str, str]:
    if isinstance(raw, dict):
        values = raw.get("values")
        if isinstance(values, dict):
            return {str(key): str(value) for key, value in values.items()}
        return {str(key): str(value) for key, value in raw.items()}
    return {}


def upgrade() -> None:
    bind = op.get_bind()
    op.add_column(
        "notes",
        sa.Column("content_hash", sa.String(64), nullable=False, server_default=""),
    )
    op.add_column(
        "notes",
        sa.Column("revision", sa.Integer(), nullable=False, server_default="1"),
    )

    tables = _tables()
    keys = {
        row["note_type_id"]: str(row["key"])
        for row in bind.execute(sa.select(tables["note_types"])).mappings()
    }
    tags_by_note: dict[Any, list[str]] = {}
    for note_id, name in bind.execute(
        sa.select(tables["note_tags"].c.note_id, tables["tags"].c.name).select_from(
            tables["note_tags"].join(
                tables["tags"],
                tables["tags"].c.tag_id == tables["note_tags"].c.tag_id,
            )
        )
    ).all():
        tags_by_note.setdefault(note_id, []).append(str(name))

    notes = tables["notes"]
    for row in bind.execute(sa.select(notes)).mappings():
        note_type_key = keys.get(row["note_type_id"])
        if not note_type_key:
            continue
        content_hash = note_content_hash(
            note_type_key,
            _field_values(row["fields"]),
            tags_by_note.get(row["note_id"], []),
        )
        bind.execute(
            sa.update(notes)
            .where(notes.c.note_id == row["note_id"])
            .values(content_hash=content_hash, revision=1)
        )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_column("notes", "revision")
    op.drop_column("notes", "content_hash")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=20
        )
    )
