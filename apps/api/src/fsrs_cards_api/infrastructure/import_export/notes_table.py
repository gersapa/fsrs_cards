"""Notes-table export: one row per note, optional metadata columns.

This is the importable companion to the shared CSV engine. A single note type
writes its real field names; mixed note types write ``Field N`` labels and force
the note-type column. A ``#key:value`` header block carries the separator, HTML,
tag separator, and special-column directives.
"""

from __future__ import annotations

import csv
import html as html_module
import io
import re
from collections import OrderedDict
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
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
from fsrs_cards_api.modules.content.multiple_choice import (
    choice_letter,
    choice_number,
)
from fsrs_cards_api.modules.import_export.errors import InvalidCsvRequest

_DELIMITER_LABELS = {
    "\t": "Tab",
    ",": "Comma",
    ";": "Semicolon",
    "|": "Pipe",
    ":": "Colon",
    " ": "Space",
}
_TAG_LABELS = {"semicolon": "Semicolon", "whitespace": "Whitespace"}
_TAG = re.compile(r"<[^>]*>")
_MAX_FIELD_COLUMNS = 200


@dataclass(frozen=True, slots=True)
class TableExport:
    content: str
    rows: int
    columns: int


def _delimiter_label(delimiter: str) -> str:
    return _DELIMITER_LABELS.get(delimiter, delimiter)


def _plain(text: str) -> str:
    return html_module.unescape(_TAG.sub("", text))


def _deck_paths(
    session: Session,
    user_id: UserId,
    deck_ids: set[UUID],
) -> dict[UUID, str]:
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

    return {deck_id: path_for(deck_id) for deck_id in deck_ids}


def _fields_for_type(session: Session, note_type_id: UUID) -> list[str]:
    rows = session.execute(
        select(note_type_fields.c.name)
        .where(note_type_fields.c.note_type_id == note_type_id)
        .order_by(note_type_fields.c.ordinal)
    ).scalars()
    return [str(name) for name in rows]


def _retention(note_cards: Sequence[Card]) -> str:
    overrides = {card.retention_override for card in note_cards}
    if len(overrides) != 1:
        return ""
    value = next(iter(overrides))
    if value is None:
        return ""
    return f"{round(value * 100)}%"


def export_notes_table(
    session: Session,
    user_id: UserId,
    *,
    note_ids: Collection[UUID] | None = None,
    deck_ids: Collection[UUID] | None = None,
    note_type: str | None = None,
    delimiter: str = "\t",
    html: bool = True,
    include_note_type: bool = False,
    include_deck: bool = False,
    include_tags: bool = True,
    include_guid: bool = True,
    include_priority: bool = True,
    include_retention: bool = True,
    tag_separator: str = "semicolon",
) -> TableExport:
    if len(delimiter) != 1:
        raise InvalidCsvRequest("delimiter must be a single character")
    if tag_separator not in _TAG_LABELS:
        raise InvalidCsvRequest("tag separator must be Semicolon or Whitespace")

    conditions = [notes.c.user_id == user_id, notes.c.deleted_at.is_(None)]
    if deck_ids is not None:
        conditions.append(notes.c.deck_id.in_(list(deck_ids)))
    selected_type_id: UUID | None = None
    if note_type is not None:
        selected_type_id = session.execute(
            select(note_types.c.note_type_id).where(
                note_types.c.user_id == user_id,
                note_types.c.key == note_type,
            )
        ).scalar_one_or_none()
        if selected_type_id is None:
            raise InvalidCsvRequest(f"unknown note type {note_type!r}")
        conditions.append(notes.c.note_type_id == selected_type_id)

    note_rows = session.execute(
        select(
            notes,
            note_types.c.key,
            note_types.c.name.label("type_name"),
        )
        .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
        .where(*conditions)
        .order_by(notes.c.created_at, notes.c.note_id)
    ).mappings().all()
    if note_ids is not None:
        wanted = set(note_ids)
        note_rows = [row for row in note_rows if row["note_id"] in wanted]

    type_ids = OrderedDict.fromkeys(
        row["note_type_id"] for row in note_rows
    )
    if selected_type_id is not None:
        type_ids = OrderedDict([(selected_type_id, None)])
    mixed = len(type_ids) > 1
    if mixed:
        include_note_type = True

    field_names: list[str] = []
    per_type_fields: dict[UUID, list[str]] = {}
    if selected_type_id is not None:
        field_names = _fields_for_type(session, selected_type_id)
        per_type_fields[selected_type_id] = field_names
    elif len(type_ids) == 1:
        single_id = next(iter(type_ids))
        field_names = _fields_for_type(session, single_id)
        per_type_fields[single_id] = field_names
    elif mixed:
        width = 0
        for type_id in type_ids:
            names = _fields_for_type(session, type_id)
            per_type_fields[type_id] = names
            width = max(width, len(names))
        width = min(width, _MAX_FIELD_COLUMNS)
        field_names = [f"Field {index + 1}" for index in range(width)]

    deck_map = _deck_paths(
        session, user_id, {row["deck_id"] for row in note_rows}
    )

    note_id_list = [row["note_id"] for row in note_rows]
    tags_map: dict[UUID, list[str]] = {}
    if note_id_list:
        for note_id, name in session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .join(
                tags,
                (tags.c.tag_id == note_tags.c.tag_id)
                & (tags.c.user_id == note_tags.c.user_id),
            )
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_(note_id_list),
            )
            .order_by(tags.c.name)
        ).all():
            tags_map.setdefault(note_id, []).append(name)

    definitions: dict[UUID, list[CardDefinition]] = {}
    if note_id_list:
        for row in session.execute(
            select(card_definitions, card_templates.c.key)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id.in_(note_id_list),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.note_id, card_definitions.c.ordinal)
        ).mappings():
            definition = card_definition_from_row(row, str(row["key"]))
            definitions.setdefault(definition.note_id, []).append(definition)

    fsrs_cards: dict[UUID, Card] = {}
    card_ids = [
        definition.fsrs_card_id
        for items in definitions.values()
        for definition in items
    ]
    if card_ids:
        for row in session.execute(
            select(cards).where(
                cards.c.user_id == user_id,
                cards.c.card_id.in_(card_ids),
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

    choice_names: dict[UUID, list[str]] = {}
    for type_id, names in per_type_fields.items():
        choices = [name for name in names if choice_number(name) is not None]
        if choices:
            choice_names[type_id] = choices
    if selected_type_id is not None:
        choices = [
            name for name in field_names if choice_number(name) is not None
        ]
        if choices:
            choice_names[selected_type_id] = choices
    choice_specs: dict[UUID, tuple[list[str], str]] = {}
    if type_ids:
        for template_row in session.execute(
            select(card_templates.c.note_type_id, card_templates.c.render).where(
                card_templates.c.note_type_id.in_(list(type_ids)),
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

    def field_value(
        type_id: UUID, name: str, fields: Mapping[str, str]
    ) -> str:
        value = fields.get(name, "")
        spec = choice_specs.get(type_id)
        if spec is not None and value:
            choices, correct_field = spec
            if name in choices:
                number = choice_number(name)
                if number is not None:
                    value = f"{choice_letter(number)}) {value}"
            elif name == correct_field:
                letters = [
                    part.strip()
                    for part in value.split(",")
                    if part.strip()
                ]
                value = "".join(f"({letter})" for letter in letters)
        return value if html else _plain(value)

    specials: list[str] = []
    if include_note_type:
        specials.append("note_type")
    if include_deck:
        specials.append("deck")
    if include_tags:
        specials.append("tags")
    if include_guid:
        specials.append("guid")
    if include_priority:
        specials.append("priority")
    if include_retention:
        specials.append("retention")

    columns = [*field_names, *specials]
    column_index = {
        name: index + 1 for index, name in enumerate(columns)
    }

    header_lines = [
        f"#separator:{_delimiter_label(delimiter)}",
        f"#html:{'true' if html else 'false'}",
        f"#tag separator:{_TAG_LABELS[tag_separator]}",
    ]
    single_type_label = (
        str(note_rows[0]["type_name"]) if note_rows and not mixed else None
    )
    if selected_type_id is not None and not note_rows and note_type is not None:
        single_type_label = note_type
    deck_paths = {deck_map.get(row["deck_id"], "") for row in note_rows}
    single_deck = next(iter(deck_paths)) if len(deck_paths) == 1 else None
    if include_note_type:
        if single_type_label and not mixed:
            header_lines.append(f"#notetype:{single_type_label}")
        else:
            header_lines.append(
                f"#notetype column:{column_index['note_type']}"
            )
    if include_deck:
        if single_deck and not mixed:
            header_lines.append(f"#deck:{single_deck}")
        else:
            header_lines.append(f"#deck column:{column_index['deck']}")
    if include_tags:
        header_lines.append(f"#tags column:{column_index['tags']}")
    if include_guid:
        header_lines.append(f"#guid column:{column_index['guid']}")
    if include_priority:
        header_lines.append(f"#priority column:{column_index['priority']}")
    if include_retention:
        header_lines.append(f"#retention column:{column_index['retention']}")

    output = io.StringIO()
    output.write("\n".join(header_lines) + "\n")
    writer = csv.writer(output, delimiter=delimiter, lineterminator="\n")
    writer.writerow(columns)

    for row in note_rows:
        note = note_from_row(row, str(row["key"]))
        type_id = row["note_type_id"]
        names = (
            field_names
            if not mixed
            else per_type_fields.get(type_id, [])
        )
        values = [
            field_value(type_id, names[index], note.fields)
            if index < len(names)
            else ""
            for index in range(len(field_names))
        ]
        note_cards = [
            fsrs_cards[definition.fsrs_card_id]
            for definition in definitions.get(note.id, [])
            if definition.fsrs_card_id in fsrs_cards
        ]
        first_card = note_cards[0] if note_cards else None
        if include_note_type:
            values.append(str(row["type_name"]))
        if include_deck:
            values.append(deck_map.get(note.deck_id, ""))
        if include_tags:
            separator = ";" if tag_separator == "semicolon" else " "
            values.append(separator.join(tags_map.get(note.id, [])))
        if include_guid:
            values.append(note.guid)
        if include_priority:
            values.append(
                str(priorities.get(first_card.id, 3) if first_card else 3)
            )
        if include_retention:
            values.append(_retention(note_cards))
        writer.writerow(values)

    return TableExport(
        content=output.getvalue(),
        rows=len(note_rows),
        columns=len(columns),
    )
