"""Library JSON v2 export, built from the existing full-library read."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from typing import Any

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.models import note_type_prefs
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.import_export.library import export_library

FORMAT = "fsrs-cards"
FORMAT_VERSION = 2


def _deck_paths(deck_rows: Sequence[Mapping[str, Any]]) -> dict[str, str]:
    by_id = {str(row["deck_id"]): row for row in deck_rows}

    def path_for(deck_id: str) -> str:
        parts: list[str] = []
        seen: set[str] = set()
        current: str | None = deck_id
        while current is not None and current not in seen:
            row = by_id.get(current)
            if row is None:
                break
            parts.append(str(row["name"]))
            seen.add(current)
            parent = row.get("parent_deck_id")
            current = str(parent) if parent else None
        return "::".join(reversed(parts))

    return {deck_id: path_for(deck_id) for deck_id in by_id}


def _note_type_prefs(
    session: Session,
    user_id: UserId,
    note_types: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    keys = {
        str(row["note_type_id"]): str(row["key"]) for row in note_types
    }
    rows = session.execute(
        select(note_type_prefs).where(note_type_prefs.c.user_id == user_id)
    ).mappings()
    prefs: list[dict[str, Any]] = []
    for row in rows:
        key = keys.get(str(row["note_type_id"]))
        if key is None:
            continue
        prefs.append(
            {
                "key": key,
                "name": row["name"],
                "latex_header": row["latex_header"],
                "latex_footer": row["latex_footer"],
                "latex_svg": row["latex_svg"],
                "allows_multiple_correct": row["allows_multiple_correct"],
                "hidden": bool(row["hidden"]),
            }
        )
    return prefs


def _is_field_based_mc(note_type: Mapping[str, Any]) -> bool:
    for template in note_type.get("templates", []):
        render = template.get("render") or {}
        if (
            render.get("kind") == "multiple_choice"
            and isinstance(render.get("choice_fields"), list)
            and render.get("choice_fields")
            and isinstance(render.get("correct_field"), str)
            and render.get("correct_field")
        ):
            return True
    return False


def export_library_v2(session: Session, user_id: UserId) -> dict[str, Any]:
    """Export the library in the ``fsrs-cards`` v2 interchange format."""
    flat = export_library(session, user_id)
    note_types = list(flat["note_types"])
    deck_paths = _deck_paths(flat["decks"])
    notes_by_id = {
        str(note["note_id"]): note for note in flat["notes"]
    }
    cards_by_id = {
        str(card["card_id"]): card for card in flat["cards"]
    }
    template_keys = {
        str(template["template_id"]): str(template["key"])
        for note_type in note_types
        for template in note_type.get("templates", [])
    }
    priorities = {
        str(row["card_id"]): int(row["priority"])
        for row in flat["card_priorities"]
    }
    logs_by_card: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for log in flat["review_logs"]:
        logs_by_card[str(log["card_id"])].append(log)
    options_by_note: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for option in flat["note_options"]:
        if option.get("deleted_at") is not None:
            continue
        options_by_note[str(option["note_id"])].append(option)

    field_mc_types = {
        str(note_type["key"])
        for note_type in note_types
        if _is_field_based_mc(note_type)
    }
    legacy_mc_types = {
        str(note_type["key"])
        for note_type in note_types
        if any(
            (template.get("render") or {}).get("kind") == "multiple_choice"
            for template in note_type.get("templates", [])
        )
        and str(note_type["key"]) not in field_mc_types
    }

    cards_by_note: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for definition in flat["card_definitions"]:
        note_id = str(definition["note_id"])
        if note_id not in notes_by_id:
            continue
        card_id = str(definition["fsrs_card_id"])
        card = cards_by_id.get(card_id)
        if card is None:
            continue
        template_key = template_keys.get(str(definition["template_id"]))
        if template_key is None:
            continue
        fsrs = {key: value for key, value in card.items() if key != "card_id"}
        cards_by_note[note_id].append(
            {
                "card_id": card_id,
                "template": template_key,
                "ordinal": int(definition["ordinal"]),
                "priority": priorities.get(card_id, 3),
                "fsrs": fsrs,
                "review_logs": list(logs_by_card.get(card_id, ())),
            }
        )

    notes: list[dict[str, Any]] = []
    for note in flat["notes"]:
        note_type_key = str(note["note_type"])
        options: list[dict[str, Any]] | None = None
        if note_type_key in legacy_mc_types:
            options = [
                {
                    "text": option["text"],
                    "is_correct": bool(option["is_correct"]),
                }
                for option in options_by_note.get(str(note["note_id"]), ())
            ]
        notes.append(
            {
                "guid": note["guid"],
                "note_type": note_type_key,
                "deck": deck_paths.get(str(note["deck_id"]), ""),
                "fields": dict(note["fields"]),
                "tags": list(note["tags"]),
                "options": options,
                "revision": int(note.get("revision", 1)),
                "content_hash": str(note.get("content_hash", "")),
                "deleted_at": note.get("deleted_at"),
                "created_at": note.get("created_at"),
                "updated_at": note.get("updated_at"),
                "cards": cards_by_note.get(str(note["note_id"]), []),
            }
        )

    items_by_session: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for item in flat["session_items"]:
        items_by_session[str(item["session_id"])].append(item)
    sessions = [
        {
            **session,
            "items": list(items_by_session.get(str(session["session_id"]), ())),
        }
        for session in flat["sessions"]
    ]

    return {
        "format": FORMAT,
        "format_version": FORMAT_VERSION,
        "schema_version": EXPECTED_SCHEMA_VERSION,
        "exported_at": flat["exported_at"],
        "note_types": note_types,
        "note_type_prefs": _note_type_prefs(session, user_id, note_types),
        "presets": flat["presets"],
        "settings": flat["user_settings"],
        "priority_labels": flat["priority_labels"],
        "decks": [
            {**deck, "path": deck_paths.get(str(deck["deck_id"]), "")}
            for deck in flat["decks"]
        ],
        "notes": notes,
        "groups": flat["groups"],
        "weight_profiles": flat["weight_profiles"],
        "sessions": sessions,
    }
