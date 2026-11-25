"""Include FrontSide in the built-in basic back templates.

Revision ID: 0056_basic_back_front_side
Revises: 0055_deck_daily_limits
Create Date: 2026-11-24
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0056_basic_back_front_side"
down_revision: str | None = "0055_deck_daily_limits"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 54

BASIC_BACK = "{{FrontSide}}\n\n<hr id=answer>\n\n{{back}}"
BASIC_REVERSE_BACK = "{{FrontSide}}\n\n<hr id=answer>\n\n{{front}}"

# The shared built-in templates only. A materialized user copy gets new template
# ids, so a custom back template is never rewritten.
UPDATES: dict[UUID, tuple[str, str]] = {
    UUID("00000000-0000-4000-8000-000000001101"): ("{{back}}", BASIC_BACK),
    UUID("00000000-0000-4000-8000-000000001201"): ("{{back}}", BASIC_BACK),
    UUID("00000000-0000-4000-8000-000000001202"): ("{{front}}", BASIC_REVERSE_BACK),
    UUID("00000000-0000-4000-8000-000000001501"): ("{{back}}", BASIC_BACK),
    UUID("00000000-0000-4000-8000-000000001502"): ("{{front}}", BASIC_REVERSE_BACK),
    UUID("00000000-0000-4000-8000-000000001601"): ("{{back}}", BASIC_BACK),
}


def _templates() -> Any:
    return sa.table(
        "card_templates",
        sa.column("template_id", sa.Uuid()),
        sa.column("render", sa.JSON()),
    )


def _rewrite(bind: sa.Connection, *, reverse: bool) -> None:
    templates = _templates()
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.template_id.in_(tuple(UPDATES))
            )
        )
        .mappings()
        .all()
    ):
        template_id = row["template_id"]
        if not isinstance(template_id, UUID):
            template_id = UUID(str(template_id))
        old, new = UPDATES[template_id]
        source, target = (new, old) if reverse else (old, new)
        render = dict(row["render"] or {})
        if render.get("answer") != source:
            continue
        render["answer"] = target
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == template_id)
            .values(render=render)
        )


def upgrade() -> None:
    _rewrite(op.get_bind(), reverse=False)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    _rewrite(op.get_bind(), reverse=True)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION - 1
        )
    )
