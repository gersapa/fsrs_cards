"""Drop the manual note headings from the shared UWorld Qbank back template.

Revision ID: 0067_note_field_headings
Revises: 0066_revision_simulator_defaults
Create Date: 2026-12-05

Card rendering now labels non-empty user-note and AI-note fields automatically,
so the template's own ``<h2>Note:</h2>`` and ``<h2>AI Note:</h2>`` would repeat
the subtitle. This is a data-only revision: it rewrites the shared built-in
template row when it still holds the old text and never touches a user-owned
copy. ``library_meta.schema_version`` stays 64.
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0067_note_field_headings"
down_revision: str | None = "0066_revision_simulator_defaults"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UWORLD_QBANK_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001801")

UWORLD_QBANK_BACK_BEFORE = """{{FrontSide}}

**Correct answer(s):** {{correct_answers}}

---

{{#explanation}}<div class="hl-blue"><strong>Explanation</strong></div>

{{explanation}}{{/explanation}}

{{#explanation_media}}{{explanation_media}}{{/explanation_media}}

{{#user_notes}}<h2>Note:</h2>

{{user_notes}}{{/user_notes}}

{{#agent_notes}}<h2>AI Note:</h2>

{{agent_notes}}{{/agent_notes}}
{{#Tags}}
<dl>
  <dt>Subject:</dt><dd>{{tag:uworld::subject}}</dd>
  <dt>System:</dt><dd>{{tag:uworld::system}}</dd>
  <dt>Topic:</dt><dd>{{tag:uworld::topic}}</dd>
</dl>
{{/Tags}}

{{source}}"""

UWORLD_QBANK_BACK_AFTER = """{{FrontSide}}

**Correct answer(s):** {{correct_answers}}

---

{{#explanation}}<div class="hl-blue"><strong>Explanation</strong></div>

{{explanation}}{{/explanation}}

{{#explanation_media}}{{explanation_media}}{{/explanation_media}}

{{#user_notes}}{{user_notes}}{{/user_notes}}

{{#agent_notes}}{{agent_notes}}{{/agent_notes}}

{{#Tags}}
<dl>
  <dt>Subject:</dt><dd>{{tag:uworld::subject}}</dd>
  <dt>System:</dt><dd>{{tag:uworld::system}}</dd>
  <dt>Topic:</dt><dd>{{tag:uworld::topic}}</dd>
</dl>
{{/Tags}}

{{source}}"""


def _tables() -> dict[str, sa.TableClause]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("user_id", sa.Uuid()),
        ),
        "templates": sa.table(
            "card_templates",
            sa.column("template_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("render", sa.JSON()),
        ),
    }


def _shared_render(bind: sa.Connection) -> dict[str, object] | None:
    tables = _tables()
    row = (
        bind.execute(
            sa.select(tables["templates"].c.render)
            .join(
                tables["note_types"],
                tables["note_types"].c.note_type_id
                == tables["templates"].c.note_type_id,
            )
            .where(
                tables["templates"].c.template_id == UWORLD_QBANK_TEMPLATE_ID,
                tables["note_types"].c.user_id.is_(None),
            )
        )
        .mappings()
        .first()
    )
    return dict(row["render"] or {}) if row is not None else None


def _apply(bind: sa.Connection, *, before: str, after: str) -> None:
    render = _shared_render(bind)
    if render is None or render.get("answer") != before:
        return
    render["answer"] = after
    tables = _tables()
    bind.execute(
        tables["templates"]
        .update()
        .where(tables["templates"].c.template_id == UWORLD_QBANK_TEMPLATE_ID)
        .values(render=render)
    )


def upgrade() -> None:
    _apply(
        op.get_bind(),
        before=UWORLD_QBANK_BACK_BEFORE,
        after=UWORLD_QBANK_BACK_AFTER,
    )


def downgrade() -> None:
    _apply(
        op.get_bind(),
        before=UWORLD_QBANK_BACK_AFTER,
        after=UWORLD_QBANK_BACK_BEFORE,
    )
