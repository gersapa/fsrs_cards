"""CSV/TSV export in the Q&A and fields-only formats.

The Q&A format writes one row per note: the note type's fields, then the note GUID
(optional), tags, importance, and retention, preceded by a ``#`` header block. The
fields-only format writes raw field columns for another SRS. Scheduling is a Library
JSON concern.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Collection, Mapping, Sequence
from typing import Any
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
from fsrs_cards_api.modules.content.importance import resolve_importance
from fsrs_cards_api.modules.content.models import CardDefinition
from fsrs_cards_api.modules.content.multiple_choice import (
    choice_letter,
    choice_number,
)
from fsrs_cards_api.modules.import_export.csv_parse import (
    delimiter_label,
    validate_delimiter,
)
from fsrs_cards_api.modules.import_export.errors import InvalidCsvRequest
from fsrs_cards_api.modules.import_export.tag_list import format_tag_list


def _deck_data(
    session: Session,
    user_id: UserId,
    deck_ids: set[UUID],
) -> tuple[dict[UUID, str], dict[UUID, Any]]:
    rows = session.execute(
        select(decks).where(decks.c.user_id == user_id)
    ).mappings().all()
    by_id = {row["deck_id"]: deck_from_row(row) for row in rows}

    def path_for(deck_id: UUID) -> str:
        parts: list[str] = []
        seen: set[UUID] = set()
        current: UUID | None = deck_id
        while current is not None and current not in seen:
            deck = by_id.get(current)
            if deck is None:
                break
            parts.append(deck.name)
            seen.add(current)
            current = deck.parent_id
        return "::".join(reversed(parts))

    return {deck_id: path_for(deck_id) for deck_id in deck_ids}, by_id


def _default_chain(by_id: Mapping[UUID, Any], deck_id: UUID) -> list[int | None]:
    chain: list[int | None] = []
    seen: set[UUID] = set()
    current: UUID | None = deck_id
    while current is not None and current not in seen:
        deck = by_id.get(current)
        if deck is None:
            break
        chain.append(deck.default_importance_tier)
        seen.add(current)
        current = deck.parent_id
    return chain


def _importance_letter(note: Any, by_id: Mapping[UUID, Any]) -> str:
    return resolve_importance(
        None,
        note.importance,
        _default_chain(by_id, note.deck_id),
    ).tier_letter


def _field_names(
    session: Session,
    note_type_ids: set[UUID],
    *,
    selected_note_type_id: UUID | None,
) -> list[str]:
    if selected_note_type_id is not None:
        selected_fields = session.execute(
            select(note_type_fields.c.name)
            .where(note_type_fields.c.note_type_id == selected_note_type_id)
            .order_by(note_type_fields.c.ordinal)
        ).scalars()
        return [str(name) for name in selected_fields]
    field_rows = session.execute(
        select(note_type_fields.c.note_type_id, note_type_fields.c.name)
        .where(note_type_fields.c.note_type_id.in_(note_type_ids))
        .order_by(note_type_fields.c.note_type_id, note_type_fields.c.ordinal)
    ).all()
    names: list[str] = []
    for _type_id, name in field_rows:
        if name not in names:
            names.append(str(name))
    return names


def _retention_value(
    note_cards: Sequence[Card],
) -> str:
    overrides = {card.retention_override for card in note_cards}
    if len(overrides) != 1:
        return ""
    value = next(iter(overrides))
    return "" if value is None else str(value)


def export_csv(
    session: Session,
    user_id: UserId,
    *,
    deck_id: UUID | None,
    note_type: str | None,
    delimiter: str,
    note_ids: Collection[UUID] | None = None,
    deck_ids: Collection[UUID] | None = None,
    format: str = "qa",
    include_guid: bool = True,
) -> str:
    validate_delimiter(delimiter)
    if format not in ("qa", "simple"):
        raise ValueError("format must be 'qa' or 'simple'")
    conditions = [notes.c.user_id == user_id, notes.c.deleted_at.is_(None)]
    if deck_id is not None:
        conditions.append(notes.c.deck_id == deck_id)
    if deck_ids is not None:
        conditions.append(notes.c.deck_id.in_(deck_ids))
    selected_note_type_id: UUID | None = None
    if note_type is not None:
        selected_note_type_id = session.execute(
            select(note_types.c.note_type_id).where(note_types.c.key == note_type)
        ).scalar_one_or_none()
        if selected_note_type_id is None:
            conditions.append(note_types.c.key == note_type)
        else:
            conditions.append(notes.c.note_type_id == selected_note_type_id)

    note_rows = session.execute(
        select(notes, note_types.c.key)
        .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
        .where(*conditions)
        .order_by(notes.c.created_at)
    ).mappings().all()
    if note_ids is not None:
        wanted = set(note_ids)
        note_rows = [row for row in note_rows if row["note_id"] in wanted]
    note_type_ids = {row["note_type_id"] for row in note_rows}
    if selected_note_type_id is not None:
        note_type_ids.add(selected_note_type_id)
    field_names = _field_names(
        session,
        note_type_ids,
        selected_note_type_id=selected_note_type_id,
    )

    deck_ids = {row["deck_id"] for row in note_rows}
    paths, decks_by_id = _deck_data(session, user_id, deck_ids)

    tags_map: dict[UUID, list[str]] = {}
    if note_rows:
        for note_id, name in session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .join(
                tags,
                (tags.c.tag_id == note_tags.c.tag_id)
                & (tags.c.user_id == note_tags.c.user_id),
            )
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_([row["note_id"] for row in note_rows]),
            )
            .order_by(tags.c.name)
        ).all():
            tags_map.setdefault(note_id, []).append(name)

    definitions: dict[UUID, list[CardDefinition]] = {}
    if note_rows:
        for row in session.execute(
            select(card_definitions, card_templates.c.key)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id.in_(
                    [row["note_id"] for row in note_rows]
                ),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
        ).mappings():
            definition = card_definition_from_row(row, str(row["key"]))
            definitions.setdefault(definition.note_id, []).append(definition)

    fsrs_cards: dict[UUID, Card] = {}
    if definitions:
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

    choice_names: dict[UUID, list[str]] = {}
    if note_type_ids:
        for name_row in session.execute(
            select(note_type_fields.c.note_type_id, note_type_fields.c.name).where(
                note_type_fields.c.note_type_id.in_(note_type_ids)
            )
        ).mappings():
            name = str(name_row["name"])
            if choice_number(name) is None:
                continue
            choice_names.setdefault(name_row["note_type_id"], []).append(name)
        for names in choice_names.values():
            names.sort(key=lambda name: choice_number(name) or 0)

    choice_specs: dict[UUID, tuple[list[str], str]] = {}
    if note_type_ids:
        for template_row in session.execute(
            select(card_templates.c.note_type_id, card_templates.c.render).where(
                card_templates.c.note_type_id.in_(note_type_ids),
                card_templates.c.deleted_at.is_(None),
            )
        ).mappings():
            render = template_row["render"] or {}
            correct_field = render.get("correct_field")
            names = choice_names.get(template_row["note_type_id"], [])
            if (
                render.get("kind") == "multiple_choice"
                and isinstance(correct_field, str)
                and correct_field
                and names
            ):
                choice_specs[template_row["note_type_id"]] = (
                    names,
                    correct_field,
                )

    def field_value(note_type_id: UUID, name: str, fields: Mapping[str, str]) -> str:
        value = fields.get(name, "")
        spec = choice_specs.get(note_type_id)
        if spec is None or not value:
            return value
        choices, correct_field = spec
        if name in choices:
            number = choice_number(name)
            if number is None:
                return value
            return f"{choice_letter(number)}) {value}"
        if name == correct_field:
            letters = [part.strip() for part in value.split(",") if part.strip()]
            return "".join(f"({letter})" for letter in letters)
        return value

    if format == "qa" and not field_names:
        raise InvalidCsvRequest(
            "the Q&A format needs a note type or at least one note"
        )

    output = io.StringIO()
    writer = csv.writer(output, delimiter=delimiter, lineterminator="\n")

    if format == "simple":
        writer.writerow(field_names)
        for row in note_rows:
            note = note_from_row(row, str(row["key"]))
            writer.writerow([note.fields.get(name, "") for name in field_names])
        return output.getvalue()

    if format == "qa":
        note_type_keys = {str(row["key"]) for row in note_rows}
        deck_names = {paths.get(row["deck_id"], "") for row in note_rows}
        qa_type = note_type or (
            next(iter(note_type_keys)) if len(note_type_keys) == 1 else None
        )
        qa_deck = next(iter(deck_names)) if len(deck_names) == 1 else None
        field_count = len(field_names)
        guid_column = field_count + 1 if include_guid else None
        tags_column = field_count + (2 if include_guid else 1)
        importance_column = field_count + (3 if include_guid else 2)
        retention_column = field_count + (4 if include_guid else 3)
        header_lines = [f"#separator:{delimiter_label(delimiter)}"]
        if qa_type:
            header_lines.append(f"#notetype:{qa_type}")
        if qa_deck:
            header_lines.append(f"#deck:{qa_deck}")
        if guid_column is not None:
            header_lines.append(f"#guid column:{guid_column}")
        header_lines.extend(
            [
                f"#tags column:{tags_column}",
                f"#importance column:{importance_column}",
                f"#retention column:{retention_column}",
            ]
        )
        output.write("\n".join(header_lines) + "\n")

        header = list(field_names)
        if include_guid:
            header.append("note_guid")
        header.extend(["tags", "importance", "retention"])
        writer.writerow(header)
        for row in note_rows:
            note = note_from_row(row, str(row["key"]))
            note_cards = [
                fsrs_cards[definition.fsrs_card_id]
                for definition in definitions.get(note.id, [])
                if definition.fsrs_card_id in fsrs_cards
            ]
            values = [
                field_value(row["note_type_id"], name, note.fields)
                for name in field_names
            ]
            if include_guid:
                values.append(note.guid)
            values.extend(
                [
                    format_tag_list(tags_map.get(note.id, [])),
                    _importance_letter(note, decks_by_id),
                    _retention_value(note_cards),
                ]
            )
            writer.writerow(values)
        return output.getvalue()

    raise ValueError("format must be 'qa' or 'simple'")
