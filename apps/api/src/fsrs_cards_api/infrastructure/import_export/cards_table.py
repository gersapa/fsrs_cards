"""Cards-table export: one row per active card with rendered Q/A text."""

from __future__ import annotations

import csv
import html as html_module
import io
import re
from collections.abc import Collection
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.models import notes
from fsrs_cards_api.modules.content.rendering import build_card_content
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.csv_parse import validate_delimiter

from .notes_table import TableExport

_TAG = re.compile(r"<[^>]*>")


def _text(value: str, html: bool) -> str:
    return value if html else html_module.unescape(_TAG.sub("", value))


def export_cards_table(
    session: Session,
    content_service: ContentService,
    user_id: UserId,
    *,
    note_ids: Collection[UUID] | None = None,
    deck_ids: Collection[UUID] | None = None,
    delimiter: str = "\t",
    html: bool = True,
) -> TableExport:
    validate_delimiter(delimiter)

    conditions = [notes.c.user_id == user_id, notes.c.deleted_at.is_(None)]
    if deck_ids is not None:
        conditions.append(notes.c.deck_id.in_(list(deck_ids)))
    ordered_note_ids = list(
        session.execute(
            select(notes.c.note_id)
            .where(*conditions)
            .order_by(notes.c.created_at, notes.c.note_id)
        ).scalars()
    )
    if note_ids is not None:
        wanted = set(note_ids)
        ordered_note_ids = [
            note_id for note_id in ordered_note_ids if note_id in wanted
        ]
    # Release the read transaction before the content service opens its own
    # units of work (SQLite uses BEGIN IMMEDIATE for every transaction).
    session.rollback()

    note_types = {
        note_type.id: note_type
        for note_type in content_service.list_note_types(
            user_id, include_hidden=True
        )
    }

    output = io.StringIO()
    writer = csv.writer(output, delimiter=delimiter, lineterminator="\n")
    writer.writerow(["Question", "Answer"])
    rows = 0
    for note_id in ordered_note_ids:
        view = content_service.get_note(user_id, note_id)
        note_type = note_types.get(view.note.note_type_id)
        if note_type is None:
            continue
        for card_view in view.cards:
            definition = card_view.definition
            template = note_type.template(definition.template_key)
            options = (
                view.options if note_type.supports_options else ()
            )
            content = build_card_content(
                definition,
                template,
                view.note,
                note_type,
                options,
            )
            writer.writerow(
                [
                    _text(content.question, html),
                    _text(
                        content.answer_only
                        if content.answer_only is not None
                        else content.answer,
                        html,
                    ),
                ]
            )
            rows += 1
    return TableExport(content=output.getvalue(), rows=rows, columns=2)
