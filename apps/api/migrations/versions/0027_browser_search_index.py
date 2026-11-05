"""Browser search read model: folded text, sort keys, and per-field rows.

Revision ID: 0027_browser_search_index
Revises: 0026_optional_basic_back
"""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Mapping, Sequence
from types import SimpleNamespace
from typing import Any

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.search_projection import (
    FieldSpec,
    deck_paths,
    project_note,
    project_tags,
)

revision = "0027_browser_search_index"
down_revision = "0026_optional_basic_back"
branch_labels = None
depends_on = None

SCHEMA_VERSION = 27

_BATCH = 1_000

NOTE_COLUMNS = (
    ("search_text_raw", sa.Text(), ""),
    ("search_text_fold", sa.Text(), ""),
    ("sort_text", sa.Text(), ""),
    ("answer_text", sa.Text(), ""),
    ("tags_text", sa.Text(), ""),
)


def _values(raw: Any) -> dict[str, str]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return {}
    if not isinstance(raw, Mapping):
        return {}
    values = raw.get("values")
    if not isinstance(values, Mapping):
        return {}
    return {str(key): str(value) for key, value in values.items()}


def _field_specs(bind: sa.Connection) -> tuple[
    dict[Any, int],
    dict[Any, Sequence[FieldSpec]],
]:
    sort_ordinals = {
        row.note_type_id: int(row.sort_field_ordinal)
        for row in bind.execute(
            sa.text(
                "select note_type_id, sort_field_ordinal from note_types"
            )
        )
    }
    specs: dict[Any, list[FieldSpec]] = defaultdict(list)
    for row in bind.execute(
        sa.text(
            "select note_type_id, ordinal, name, exclude_from_search "
            "from note_type_fields"
        )
    ):
        specs[row.note_type_id].append(
            FieldSpec(
                name=str(row.name),
                ordinal=int(row.ordinal),
                exclude_from_search=bool(row.exclude_from_search),
            )
        )
    return sort_ordinals, specs


def _note_batches(bind: sa.Connection):
    last: Any = None
    while True:
        if last is None:
            rows = bind.execute(
                sa.text(
                    "select note_id, user_id, note_type_id, fields from notes "
                    "order by note_id limit :limit"
                ),
                {"limit": _BATCH},
            ).all()
        else:
            rows = bind.execute(
                sa.text(
                    "select note_id, user_id, note_type_id, fields from notes "
                    "where note_id > :last order by note_id limit :limit"
                ),
                {"last": last, "limit": _BATCH},
            ).all()
        if not rows:
            return
        yield rows
        last = rows[-1].note_id


def _backfill_notes(bind: sa.Connection) -> None:
    sort_ordinals, specs_by_type = _field_specs(bind)
    for rows in _note_batches(bind):
        updates: list[dict[str, Any]] = []
        inserts: list[dict[str, Any]] = []
        deletes: list[dict[str, Any]] = []
        for row in rows:
            specs = specs_by_type.get(row.note_type_id, [])
            projection = project_note(
                _values(row.fields),
                specs,
                sort_ordinals.get(row.note_type_id, 0),
            )
            updates.append(
                {
                    "note_id": row.note_id,
                    "search_text_raw": projection.search_text_raw,
                    "search_text_fold": projection.search_text_fold,
                    "has_searchable_fields": projection.has_searchable_fields,
                    "sort_text": projection.sort_text,
                    "answer_text": projection.answer_text,
                }
            )
            deletes.append(
                {"user_id": row.user_id, "note_id": row.note_id}
            )
            inserts.extend(
                {
                    "user_id": row.user_id,
                    "note_id": row.note_id,
                    "ordinal": field.ordinal,
                    "field_name": field.field_name,
                    "field_name_fold": field.field_name_fold,
                    "field_text": field.field_text,
                    "field_fold": field.field_fold,
                    "searchable": field.searchable,
                }
                for field in projection.fields
            )
        bind.execute(
            sa.text(
                "delete from note_search_fields "
                "where user_id = :user_id and note_id = :note_id"
            ),
            deletes,
        )
        if inserts:
            bind.execute(
                sa.text(
                    "insert into note_search_fields "
                    "(user_id, note_id, ordinal, field_name, field_name_fold, "
                    "field_text, field_fold, searchable) values "
                    "(:user_id, :note_id, :ordinal, :field_name, "
                    ":field_name_fold, :field_text, :field_fold, :searchable)"
                ),
                inserts,
            )
        bind.execute(
            sa.text(
                "update notes set search_text_raw = :search_text_raw, "
                "search_text_fold = :search_text_fold, "
                "has_searchable_fields = :has_searchable_fields, "
                "sort_text = :sort_text, answer_text = :answer_text "
                "where note_id = :note_id"
            ),
            updates,
        )


def _backfill_tags_text(bind: sa.Connection) -> None:
    names: dict[Any, list[str]] = defaultdict(list)
    for row in bind.execute(
        sa.text(
            "select nt.note_id, t.name from note_tags nt "
            "join tags t on t.user_id = nt.user_id and t.tag_id = nt.tag_id "
            "order by nt.note_id, t.name"
        )
    ):
        names[row.note_id].append(str(row.name))
    updates = [
        {"note_id": note_id, "tags_text": project_tags(values)}
        for note_id, values in names.items()
    ]
    if updates:
        bind.execute(
            sa.text("update notes set tags_text = :tags_text where note_id = :note_id"),
            updates,
        )


def _backfill_decks(bind: sa.Connection) -> None:
    rows = bind.execute(
        sa.text("select deck_id, parent_deck_id, name, user_id from decks")
    ).all()
    decks = [
        SimpleNamespace(
            id=row.deck_id,
            parent_id=row.parent_deck_id,
            name=str(row.name),
        )
        for row in rows
    ]
    paths = deck_paths(decks)
    updates = [
        {
            "deck_id": deck.id,
            "path_text": paths.get(deck.id, ""),
            "path_fold": paths.get(deck.id, "").casefold(),
        }
        for deck in decks
    ]
    if updates:
        bind.execute(
            sa.text(
                "update decks set path_text = :path_text, path_fold = :path_fold "
                "where deck_id = :deck_id"
            ),
            updates,
        )


def _backfill_templates(bind: sa.Connection) -> None:
    rows = bind.execute(
        sa.text("select template_id, name from card_templates")
    ).all()
    updates = [
        {"template_id": row.template_id, "name_fold": str(row.name).casefold()}
        for row in rows
    ]
    if updates:
        bind.execute(
            sa.text(
                "update card_templates set name_fold = :name_fold "
                "where template_id = :template_id"
            ),
            updates,
        )


def _backfill_tag_names(bind: sa.Connection) -> None:
    rows = bind.execute(sa.text("select tag_id, name from tags")).all()
    updates = [
        {"tag_id": row.tag_id, "name_fold": str(row.name).casefold()}
        for row in rows
    ]
    if updates:
        bind.execute(
            sa.text("update tags set name_fold = :name_fold where tag_id = :tag_id"),
            updates,
        )


def upgrade() -> None:
    for name, column_type, default in NOTE_COLUMNS:
        op.add_column(
            "notes",
            sa.Column(name, column_type, nullable=False, server_default=default),
        )
    op.add_column(
        "notes",
        sa.Column(
            "has_searchable_fields",
            sa.Boolean(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "decks",
        sa.Column("path_text", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "decks",
        sa.Column("path_fold", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "card_templates",
        sa.Column(
            "name_fold",
            sa.String(length=300),
            nullable=False,
            server_default="",
        ),
    )
    op.add_column(
        "tags",
        sa.Column(
            "name_fold",
            sa.String(length=200),
            nullable=False,
            server_default="",
        ),
    )
    op.create_table(
        "note_search_fields",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("note_id", sa.Uuid(), primary_key=True),
        sa.Column("ordinal", sa.Integer(), primary_key=True),
        sa.Column("field_name", sa.String(length=50), nullable=False),
        sa.Column("field_name_fold", sa.String(length=150), nullable=False),
        sa.Column("field_text", sa.Text(), nullable=False),
        sa.Column("field_fold", sa.Text(), nullable=False),
        sa.Column(
            "searchable",
            sa.Boolean(),
            nullable=False,
            server_default="0",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "note_id"],
            ["notes.user_id", "notes.note_id"],
            name="fk_note_search_fields_user_id_note_id_notes",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "ordinal >= 0",
            name="ck_note_search_fields_ordinal",
        ),
    )
    op.create_index(
        "ix_note_search_fields_user_id_field_name_fold",
        "note_search_fields",
        ["user_id", "field_name_fold"],
    )

    bind = op.get_bind()
    _backfill_notes(bind)
    _backfill_tags_text(bind)
    _backfill_decks(bind)
    _backfill_templates(bind)
    _backfill_tag_names(bind)
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": SCHEMA_VERSION},
    )
    # Give the planner statistics for the new columns and backfilled rows.
    bind.execute(sa.text("ANALYZE"))


def downgrade() -> None:
    op.drop_index(
        "ix_note_search_fields_user_id_field_name_fold",
        table_name="note_search_fields",
    )
    op.drop_table("note_search_fields")
    for name in (
        "tags",
        "card_templates",
        "decks",
    ):
        if name == "tags":
            op.drop_column(name, "name_fold")
        elif name == "card_templates":
            op.drop_column(name, "name_fold")
        else:
            op.drop_column(name, "path_fold")
            op.drop_column(name, "path_text")
    for name, _column_type, _default in reversed(NOTE_COLUMNS):
        op.drop_column("notes", name)
    op.drop_column("notes", "has_searchable_fields")
    bind = op.get_bind()
    bind.execute(
        sa.text("update library_meta set schema_version = :version"),
        {"version": 26},
    )
