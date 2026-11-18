"""Library JSON v2 export, built from the existing full-library read."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.models import note_type_prefs
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.import_export.library import export_library
from fsrs_cards_api.modules.content.multiple_choice import choice_number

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
                "quick_add": row["quick_add"],
                "hidden": bool(row["hidden"]),
            }
        )
    return prefs


def _is_field_based_mc(note_type: Mapping[str, Any]) -> bool:
    field_names = {
        str(field.get("name"))
        for field in note_type.get("fields", [])
        if isinstance(field, Mapping)
    }
    if not any(choice_number(name) is not None for name in field_names):
        return False
    for template in note_type.get("templates", []):
        render = template.get("render") or {}
        correct_field = render.get("correct_field")
        if (
            render.get("kind") == "multiple_choice"
            and isinstance(correct_field, str)
            and correct_field in field_names
        ):
            return True
    return False


def _filter_flat(
    flat: Mapping[str, Any],
    *,
    note_ids: set[str] | None,
    deck_ids: set[str] | None,
) -> dict[str, Any]:
    """Keep the selected notes and every row needed to restore them."""
    if note_ids is None and deck_ids is None:
        return dict(flat)

    notes = [
        note
        for note in flat["notes"]
        if note.get("deleted_at") is None
        and (note_ids is None or str(note["note_id"]) in note_ids)
        and (deck_ids is None or str(note["deck_id"]) in deck_ids)
    ]
    selected_note_ids = {str(note["note_id"]) for note in notes}
    definitions = [
        definition
        for definition in flat["card_definitions"]
        if str(definition["note_id"]) in selected_note_ids
    ]
    card_ids = {str(definition["fsrs_card_id"]) for definition in definitions}
    note_type_keys = {str(note["note_type"]) for note in notes}
    note_types = [
        note_type
        for note_type in flat["note_types"]
        if str(note_type["key"]) in note_type_keys
    ]

    all_decks = {
        str(deck["deck_id"]): deck for deck in flat["decks"]
    }
    keep_deck_ids = set(deck_ids or ())
    keep_deck_ids.update(str(note["deck_id"]) for note in notes)
    for start in list(keep_deck_ids):
        current = all_decks.get(start)
        seen: set[str] = set()
        while current is not None:
            deck_key = str(current["deck_id"])
            if deck_key in seen:
                break
            seen.add(deck_key)
            keep_deck_ids.add(deck_key)
            parent = current.get("parent_deck_id")
            current = all_decks.get(str(parent)) if parent else None
    decks = [
        deck for deck in flat["decks"] if str(deck["deck_id"]) in keep_deck_ids
    ]

    preset_ids = {
        str(card["preset_id"])
        for card in flat["cards"]
        if str(card["card_id"]) in card_ids
    }
    preset_ids.update(str(deck["preset_id"]) for deck in decks)
    preset_ids.update(
        str(log["preset_id"])
        for log in flat["review_logs"]
        if str(log["card_id"]) in card_ids
    )
    settings = flat.get("user_settings")
    if settings and settings.get("default_preset_id"):
        preset_ids.add(str(settings["default_preset_id"]))
    presets = [
        preset
        for preset in flat["presets"]
        if str(preset["preset_id"]) in preset_ids
    ]

    options = [
        option
        for option in flat["note_options"]
        if str(option["note_id"]) in selected_note_ids
    ]
    priorities = [
        priority
        for priority in flat["card_priorities"]
        if str(priority["card_id"]) in card_ids
    ]
    kept_tag_names = {
        str(tag) for note in notes for tag in note.get("tags", ())
    }
    tags = [
        tag for tag in flat["tags"] if str(tag["name"]) in kept_tag_names
    ]

    groups = []
    for group in flat["groups"]:
        members = [
            str(card_id) for card_id in group.get("member_card_ids", ())
        ]
        if members and all(member in card_ids for member in members):
            groups.append(group)

    profiles = []
    for profile in flat["weight_profiles"]:
        weights = profile.get("weights") or {}
        if weights and all(
            str(deck_id) in keep_deck_ids for deck_id in weights
        ):
            profiles.append(profile)

    items_by_session: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    for item in flat["session_items"]:
        items_by_session[str(item["session_id"])].append(item)
    sessions = []
    kept_session_ids: set[str] = set()
    for session in flat["sessions"]:
        session_id = str(session["session_id"])
        items = items_by_session.get(session_id, [])
        if items and all(
            str(item["card_id"]) in card_ids for item in items
        ):
            sessions.append(session)
            kept_session_ids.add(session_id)
    session_items = [
        item
        for item in flat["session_items"]
        if str(item["session_id"]) in kept_session_ids
    ]

    return {
        **flat,
        "note_types": note_types,
        "presets": presets,
        "cards": [
            card
            for card in flat["cards"]
            if str(card["card_id"]) in card_ids
        ],
        "review_logs": [
            log
            for log in flat["review_logs"]
            if str(log["card_id"]) in card_ids
        ],
        "decks": decks,
        "notes": notes,
        "note_options": options,
        "card_definitions": definitions,
        "tags": tags,
        "card_priorities": priorities,
        "groups": groups,
        "weight_profiles": profiles,
        "sessions": sessions,
        "session_items": session_items,
    }


def export_library_v2(
    session: Session,
    user_id: UserId,
    *,
    note_ids: Collection[UUID] | None = None,
    deck_ids: Collection[UUID] | None = None,
    scope: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Export the library in the ``fsrs-cards`` v2 interchange format."""
    flat = export_library(session, user_id)
    if note_ids is not None or deck_ids is not None:
        flat = _filter_flat(
            flat,
            note_ids=(
                {str(note_id) for note_id in note_ids}
                if note_ids is not None
                else None
            ),
            deck_ids=(
                {str(deck_id) for deck_id in deck_ids}
                if deck_ids is not None
                else None
            ),
        )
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
                "deleted_at": definition.get("deleted_at"),
                "deleted_reason": definition.get("deleted_reason"),
                "deletion_batch_id": definition.get("deletion_batch_id"),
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
                "deleted_reason": note.get("deleted_reason"),
                "deletion_batch_id": note.get("deletion_batch_id"),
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

    result: dict[str, Any] = {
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
    if scope is not None:
        scope_meta = dict(scope)
        scope_meta["note_count"] = len(notes)
        if scope_meta.get("kind") == "notes":
            scope_meta["note_guids"] = [
                str(note["guid"]) for note in notes
            ]
        result["scope"] = scope_meta
    return result
