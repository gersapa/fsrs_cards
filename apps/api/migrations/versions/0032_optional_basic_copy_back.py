"""Make the answer optional on pre-existing user-owned basic note types.

ADR 0074 made ``back`` optional on the shared basic built-ins, but a copy
materialized before that migration kept its own required flag. This data-only
migration clears the flag on user-owned basic types so a question can be
captured before its answer exists. It changes no schema.

Revision ID: 0032_optional_basic_copy_back
Revises: 0031_quick_add_materialized_defaults
Create Date: 2026-11-05
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0032_optional_basic_copy_back"
down_revision: str | None = "0031_quick_add_materialized_defaults"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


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


def upgrade() -> None:
    bind = op.get_bind()
    note_types = sa.table(
        "note_types",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("user_id", sa.Uuid()),
    )
    templates = sa.table(
        "card_templates",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("render", sa.JSON()),
        sa.column("deleted_at", sa.DateTime(timezone=True)),
    )
    fields = sa.table(
        "note_type_fields",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("name", sa.String()),
        sa.column("required", sa.Boolean()),
    )

    owned = bind.execute(
        sa.select(note_types.c.note_type_id).where(
            note_types.c.user_id.is_not(None)
        )
    ).scalars().all()
    for note_type_id in owned:
        renders = bind.execute(
            sa.select(templates.c.render).where(
                templates.c.note_type_id == note_type_id,
                templates.c.deleted_at.is_(None),
            )
        ).scalars().all()
        if _kind(renders) != "basic":
            continue
        bind.execute(
            fields.update()
            .where(
                fields.c.note_type_id == note_type_id,
                fields.c.name == "back",
            )
            .values(required=False)
        )


def downgrade() -> None:
    # The previous values are not recorded; leaving the answer optional is
    # harmless and matches ADR 0074.
    pass
