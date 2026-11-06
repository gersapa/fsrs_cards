"""Mark materialized Basic/Cloze copies for the Fast Add selector.

Editing a built-in's fields or templates hides the shared row and moves the
user's notes to a user-owned copy. The shared row still carries
``quick_add = true`` from migration 0029, but the copy starts false. This
data-only migration marks the copy so Fast Add keeps offering the family the
user actually uses. It does not change the schema version.

Revision ID: 0031_quick_add_materialized_defaults
Revises: 0030_session_soft_delete
Create Date: 2026-11-05
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0031_quick_add_materialized_defaults"
down_revision: str | None = "0030_session_soft_delete"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BASIC_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000001")
CLOZE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000003")


def _kind(renders: Sequence[object]) -> str:
    kinds = {
        str(render.get("kind", "basic")) if isinstance(render, dict) else "basic"
        for render in renders
    }
    if "multiple_choice" in kinds:
        return "multiple_choice"
    if "cloze" in kinds:
        return "cloze"
    return "basic"


def _backfill() -> None:
    bind = op.get_bind()
    note_types = sa.table(
        "note_types",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("user_id", sa.Uuid()),
        sa.column("name", sa.String()),
        sa.column("quick_add", sa.Boolean()),
    )
    prefs = sa.table(
        "note_type_user_prefs",
        sa.column("user_id", sa.Uuid()),
        sa.column("note_type_id", sa.Uuid()),
        sa.column("name", sa.String()),
        sa.column("hidden", sa.Boolean()),
    )
    templates = sa.table(
        "card_templates",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("render", sa.JSON()),
        sa.column("deleted_at", sa.DateTime(timezone=True)),
    )
    notes = sa.table(
        "notes",
        sa.column("user_id", sa.Uuid()),
        sa.column("note_type_id", sa.Uuid()),
        sa.column("deleted_at", sa.DateTime(timezone=True)),
    )

    hidden_defaults = bind.execute(
        sa.select(
            prefs.c.user_id,
            prefs.c.note_type_id,
            prefs.c.name,
        ).where(
            prefs.c.note_type_id.in_((BASIC_NOTE_TYPE_ID, CLOZE_NOTE_TYPE_ID)),
            prefs.c.hidden.is_(True),
        )
    ).all()
    for user_id, shared_id, pref_name in hidden_defaults:
        target_kind = (
            "basic" if shared_id == BASIC_NOTE_TYPE_ID else "cloze"
        )
        shared_name = bind.execute(
            sa.select(note_types.c.name).where(
                note_types.c.note_type_id == shared_id
            )
        ).scalar_one()
        effective_name = pref_name or shared_name
        candidates = bind.execute(
            sa.select(note_types.c.note_type_id, note_types.c.name).where(
                note_types.c.user_id == user_id
            )
        ).all()
        for note_type_id, name in candidates:
            renders = bind.execute(
                sa.select(templates.c.render).where(
                    templates.c.note_type_id == note_type_id,
                    templates.c.deleted_at.is_(None),
                )
            ).scalars().all()
            if _kind(renders) != target_kind:
                continue
            note_count = bind.execute(
                sa.select(sa.func.count())
                .select_from(notes)
                .where(
                    notes.c.user_id == user_id,
                    notes.c.note_type_id == note_type_id,
                    notes.c.deleted_at.is_(None),
                )
            ).scalar_one()
            name_matches = (
                (name or "").casefold() == (effective_name or "").casefold()
            )
            if note_count or name_matches:
                bind.execute(
                    note_types.update()
                    .where(note_types.c.note_type_id == note_type_id)
                    .values(quick_add=True)
                )


def upgrade() -> None:
    _backfill()


def downgrade() -> None:
    # The previous values are not recorded; leaving the marks is harmless.
    pass
