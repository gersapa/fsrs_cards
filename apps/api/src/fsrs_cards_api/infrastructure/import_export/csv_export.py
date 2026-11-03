"""CSV/TSV export from the documented schema."""

from __future__ import annotations

import csv
import io
from collections.abc import Mapping
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.mappers import (
    card_definition_from_row,
    deck_from_row,
    note_from_row,
)
from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    card_priorities,
    card_templates,
    decks,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    tags,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.mappers import card_from_row
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.models import CardDefinition

BASE_COLUMNS = (
    "note_id",
    "note_type",
    "deck_id",
    "deck_name",
    "tags",
    "priority",
)
CARD_COLUMNS = (
    "card_id",
    "state",
    "due",
    "reps",
    "lapses",
    "stability",
    "difficulty",
)


def export_csv(
    session: Session,
    user_id: UserId,
    *,
    deck_id: UUID | None,
    delimiter: str,
) -> str:
    if len(delimiter) != 1:
        raise ValueError("delimiter must be a single character")
    conditions = [notes.c.user_id == user_id, notes.c.deleted_at.is_(None)]
    if deck_id is not None:
        conditions.append(notes.c.deck_id == deck_id)
    note_rows = session.execute(
        select(notes, note_types.c.key)
        .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
        .where(*conditions)
        .order_by(notes.c.created_at)
    ).mappings().all()
    if not note_rows:
        output = io.StringIO()
        csv.writer(
            output,
            delimiter=delimiter,
            lineterminator="\n",
        ).writerow([*BASE_COLUMNS, *CARD_COLUMNS])
        return output.getvalue()
    note_type_ids = {row["note_type_id"] for row in note_rows}
    field_rows = session.execute(
        select(note_type_fields.c.note_type_id, note_type_fields.c.name)
        .where(note_type_fields.c.note_type_id.in_(note_type_ids))
        .order_by(note_type_fields.c.note_type_id, note_type_fields.c.ordinal)
    ).all()
    field_names: list[str] = []
    for _type_id, name in field_rows:
        if name not in field_names:
            field_names.append(name)

    deck_ids = {row["deck_id"] for row in note_rows}
    deck_map = {
        deck.id: deck
        for deck in (
            deck_from_row(row)
            for row in session.execute(
                select(decks).where(
                    decks.c.user_id == user_id,
                    decks.c.deck_id.in_(deck_ids),
                )
            ).mappings()
        )
    }
    tags_map: dict[UUID, list[str]] = {}
    for note_id, name in session.execute(
        select(note_tags.c.note_id, tags.c.name)
        .join(
            tags,
            (tags.c.tag_id == note_tags.c.tag_id) & (tags.c.user_id == note_tags.c.user_id),
        )
        .where(note_tags.c.user_id == user_id)
        .order_by(tags.c.name)
    ).all():
        tags_map.setdefault(note_id, []).append(name)

    definitions: dict[UUID, list[CardDefinition]] = {}
    for row in session.execute(
        select(card_definitions, card_templates.c.key)
        .join(
            card_templates,
            card_templates.c.template_id == card_definitions.c.template_id,
        )
        .where(
            card_definitions.c.user_id == user_id,
            card_definitions.c.note_id.in_([row["note_id"] for row in note_rows]),
            card_definitions.c.deleted_at.is_(None),
        )
        .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
    ).mappings():
        definition = card_definition_from_row(row, str(row["key"]))
        definitions.setdefault(definition.note_id, []).append(definition)

    fsrs_cards: dict[UUID, Card] = {}
    for row in session.execute(
        select(cards).where(
            cards.c.user_id == user_id,
            cards.c.card_id.in_(
                [
                    definition.fsrs_card_id
                    for items in definitions.values()
                    for definition in items
                ]
            ),
        )
    ).mappings():
        card = card_from_row(row)
        fsrs_cards[card.id] = card
    priorities = {
        row[0]: row[1]
        for row in session.execute(
            select(card_priorities.c.card_id, card_priorities.c.priority).where(
                card_priorities.c.user_id == user_id
            )
        ).all()
    }

    choice_specs: dict[UUID, tuple[list[str], str]] = {}
    for template_row in session.execute(
        select(card_templates.c.note_type_id, card_templates.c.render).where(
            card_templates.c.note_type_id.in_(note_type_ids),
            card_templates.c.deleted_at.is_(None),
        )
    ).mappings():
        render = template_row["render"] or {}
        raw_choices = render.get("choice_fields")
        correct_field = render.get("correct_field")
        if (
            render.get("kind") == "multiple_choice"
            and isinstance(raw_choices, list)
            and isinstance(correct_field, str)
        ):
            choice_specs[template_row["note_type_id"]] = (
                [str(name) for name in raw_choices],
                correct_field,
            )

    def field_value(note_type_id: UUID, name: str, fields: Mapping[str, str]) -> str:
        value = fields.get(name, "")
        spec = choice_specs.get(note_type_id)
        if spec is None or not value:
            return value
        choices, correct_field = spec
        if name in choices:
            return f"{chr(ord('a') + choices.index(name))}. {value}"
        if name == correct_field:
            letters = [part.strip() for part in value.split(",") if part.strip()]
            return "".join(f"({letter})" for letter in letters)
        return value

    output = io.StringIO()
    writer = csv.writer(output, delimiter=delimiter, lineterminator="\n")
    writer.writerow([*BASE_COLUMNS, *field_names, *CARD_COLUMNS])
    for row in note_rows:
        note = note_from_row(row, str(row["key"]))
        deck = deck_map.get(note.deck_id)
        for definition in definitions.get(note.id, []):
            export_card = fsrs_cards.get(definition.fsrs_card_id)
            if export_card is None:
                continue
            writer.writerow(
                [
                    str(note.id),
                    note.note_type_key,
                    str(note.deck_id),
                    deck.name if deck is not None else "",
                    ";".join(tags_map.get(note.id, [])),
                    priorities.get(export_card.id, 3),
                    *(
                        field_value(row["note_type_id"], name, note.fields)
                        for name in field_names
                    ),
                    str(export_card.id),
                    int(export_card.state),
                    export_card.due.isoformat(),
                    export_card.reps,
                    export_card.lapses,
                    export_card.stability if export_card.stability is not None else "",
                    export_card.difficulty if export_card.difficulty is not None else "",
                ]
            )
    return output.getvalue()
