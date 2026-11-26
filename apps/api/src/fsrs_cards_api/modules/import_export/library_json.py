"""Import for the full ``fsrs-cards`` v2 library format.

The format is portable (note types by key, decks by path, notes by GUID) and
supports two modes: restoring an empty library with scheduling fidelity, and
merging content into an existing library.
"""

from __future__ import annotations

import json
from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.models import (
    decks,
    groups,
    importance_labels,
    note_types,
    notes,
    tags,
    weight_profiles,
)
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
)
from fsrs_cards_api.infrastructure.import_export.library import (
    _branch_tenths,
    _insert_imported_note_type,
    import_library,
)
from fsrs_cards_api.infrastructure.sessions.models import (
    review_sessions,
)
from fsrs_cards_api.modules.content.hashing import note_content_hash
from fsrs_cards_api.modules.content.importance import validate_tier
from fsrs_cards_api.modules.content.models import NoteOptionInput, NoteType
from fsrs_cards_api.modules.content.note_types import custom_note_type_key
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.errors import (
    ImportValidationError,
    LegacyJsonFormat,
    LibraryNotEmpty,
    UnsupportedFormatVersion,
    UnsupportedLibrarySchema,
)
from fsrs_cards_api.modules.import_export.notes import (
    ImportIssue,
    ImportReport,
    IncomingNote,
    NoteImportOptions,
    import_notes,
)

FORMAT = "fsrs-cards"
FORMAT_VERSION = 3
SUPPORTED_FORMAT_VERSIONS = (2, 3)
V1_SCHEMA_VERSION = 9


def parse_library_json(content: str) -> dict[str, Any]:
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            f"the file is not valid JSON: {exc.msg} at line {exc.lineno}"
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the JSON root must be an object")
    fmt = payload.get("format")
    version = payload.get("format_version")
    if fmt is None and version == 1:
        raise LegacyJsonFormat()
    if fmt != FORMAT:
        raise ImportValidationError(
            f"expected format {FORMAT!r}; this is not a Library JSON file"
        )
    if version == 1:
        raise LegacyJsonFormat()
    if version not in SUPPORTED_FORMAT_VERSIONS:
        raise UnsupportedFormatVersion(str(version))
    schema_version = payload.get("schema_version")
    if not isinstance(schema_version, int) or isinstance(schema_version, bool):
        raise ImportValidationError("schema_version must be an integer")
    if schema_version > EXPECTED_SCHEMA_VERSION:
        raise UnsupportedLibrarySchema(str(schema_version))
    for field in ("note_types", "decks", "notes"):
        if field in payload and not isinstance(payload[field], list):
            raise ImportValidationError(f"{field!r} must be an array")
    return payload


def library_is_empty(session: Session, user_id: UserId) -> bool:
    from fsrs_cards_api.infrastructure.exam_planning.models import exam_plans
    from fsrs_cards_api.modules.content.importance import (
        DEFAULT_IMPORTANCE_LABELS,
    )

    for table in (
        notes,
        cards,
        review_logs,
        review_sessions,
        groups,
        weight_profiles,
        exam_plans,
        tags,
    ):
        count = session.execute(
            select(func.count()).select_from(table).where(table.c.user_id == user_id)
        ).scalar_one()
        if int(count):
            return False
    custom_types = session.execute(
        select(func.count())
        .select_from(note_types)
        .where(note_types.c.user_id == user_id)
    ).scalar_one()
    if int(custom_types):
        return False

    # Bootstrap defaults are the only structural rows a restore may replace.
    deck_names = session.execute(
        select(decks.c.name).where(decks.c.user_id == user_id)
    ).scalars().all()
    if len(deck_names) > 1 or (deck_names and deck_names[0] != "Default"):
        return False
    preset_names = session.execute(
        select(presets.c.name).where(presets.c.user_id == user_id)
    ).scalars().all()
    if len(preset_names) > 1 or (preset_names and preset_names[0] != "Default"):
        return False
    labels = {
        (int(tier), str(label), int(value)): True
        for tier, label, value in session.execute(
            select(
                importance_labels.c.tier,
                importance_labels.c.label,
                importance_labels.c.value_tenths,
            ).where(importance_labels.c.user_id == user_id)
        ).all()
    }
    defaults = {
        (label.tier, label.label, label.value_tenths): True
        for label in DEFAULT_IMPORTANCE_LABELS
    }
    return labels == defaults


def summarize_library_json(payload: Mapping[str, Any]) -> dict[str, Any]:
    note_rows = payload.get("notes", [])
    card_count = 0
    log_count = 0
    preview: list[dict[str, Any]] = []
    for index, note in enumerate(note_rows, start=1):
        if not isinstance(note, dict):
            continue
        note_cards = note.get("cards") or []
        card_count += len(note_cards)
        for card in note_cards:
            log_count += len(card.get("review_logs", []))
        if index <= 5:
            fields = note.get("fields") or {}
            first = ""
            if isinstance(fields, dict) and fields:
                first = str(next(iter(fields.values())))
            preview.append(
                {
                    "note_type": note.get("note_type"),
                    "deck": note.get("deck"),
                    "first_field": first[:200],
                    "tags": list(note.get("tags") or []),
                }
            )
    return {
        "format_version": int(payload.get("format_version", FORMAT_VERSION)),

        "schema_version": int(payload.get("schema_version", 0)),
        "exported_at": payload.get("exported_at"),
        "note_type_count": len(payload.get("note_types", [])),
        "deck_count": len(payload.get("decks", [])),
        "note_count": len(note_rows),
        "card_count": card_count,
        "review_log_count": log_count,
        "notes_preview": preview,
    }


def _optional_tier(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return validate_tier(value)
    except ValueError as exc:
        raise ImportValidationError(str(exc)) from exc


def _stamp(payload: Mapping[str, Any], value: Any = None) -> str:
    if isinstance(value, str) and value:
        return value
    exported = payload.get("exported_at")
    if isinstance(exported, str) and exported:
        return exported
    return datetime.now(UTC).isoformat()


def _type_field_names(data: Mapping[str, Any]) -> tuple[str, ...]:
    return tuple(str(field.get("name")) for field in data.get("fields", []))


def _type_template_keys(data: Mapping[str, Any]) -> tuple[str, ...]:
    return tuple(str(item.get("key")) for item in data.get("templates", []))


def _type_matches(existing: NoteType, data: Mapping[str, Any]) -> bool:
    return (
        tuple(existing.field_names) == _type_field_names(data)
        and tuple(template.key for template in existing.templates)
        == _type_template_keys(data)
    )


def _compatible_type(
    current_types: Sequence[NoteType],
    data: Mapping[str, Any],
) -> NoteType | None:
    """Find a local type with the same fields/templates under an import name.

    A ``.fsznt`` or earlier import can create ``Name (imported)`` for a
    definition that later arrives under its original key. Reusing that type
    keeps GUID identity on the same note type instead of creating a duplicate
    type and reporting a cross-type GUID conflict for every note.
    """
    source_name = str(data.get("name") or data.get("key") or "")
    candidates = [
        note_type
        for note_type in current_types
        if _type_matches(note_type, data)
    ]
    if not candidates:
        return None
    exact = next(
        (note_type for note_type in candidates if note_type.name == source_name),
        None,
    )
    if exact is not None:
        return exact
    if source_name:
        imported = next(
            (
                note_type
                for note_type in candidates
                if note_type.name.startswith(f"{source_name} (imported")
            ),
            None,
        )
        if imported is not None:
            return imported
    return None


def _type_v1(
    data: Mapping[str, Any],
    *,
    note_type_id: UUID,
    key: str,
    template_ids: Sequence[UUID] | None = None,
) -> dict[str, Any]:
    raw_templates = data.get("templates", [])
    templates = []
    for index, template in enumerate(raw_templates):
        template_id = (
            template_ids[index]
            if template_ids is not None and index < len(template_ids)
            else uuid4()
        )
        templates.append(
            {
                "template_id": str(template_id),
                "key": str(template["key"]),
                "name": str(template.get("name") or template["key"]),
                "ordinal": int(template.get("ordinal", index)),
                "render": dict(template.get("render") or {}),
            }
        )
    return {
        "note_type_id": str(note_type_id),
        "key": key,
        "name": str(data.get("name") or key),
        "schema_version": int(data.get("schema_version", 1)),
        "latex_header": data.get("latex_header"),
        "latex_footer": data.get("latex_footer"),
        "latex_svg": bool(data.get("latex_svg", False)),
        "sort_field_ordinal": int(data.get("sort_field_ordinal", 0)),
        "allows_multiple_correct": bool(data.get("allows_multiple_correct", False)),
        "quick_add": bool(data.get("quick_add", False)),
        "fields": [
            {
                "name": str(field["name"]),
                "field_type": str(field.get("field_type", "text")),
                "required": bool(field.get("required", False)),
                "ordinal": int(field.get("ordinal", index)),
                "description": field.get("description"),
                "font_name": field.get("font_name"),
                "font_size": field.get("font_size"),
                "html_editor": bool(field.get("html_editor", False)),
                "rtl": bool(field.get("rtl", False)),
                "collapsed": bool(field.get("collapsed", False)),
                "exclude_from_search": bool(field.get("exclude_from_search", False)),
            }
            for index, field in enumerate(data.get("fields", []))
        ],
        "templates": templates,
    }


def _unique_key(base: str, used: set[str]) -> str:
    candidate = custom_note_type_key(base, "import")
    suffix = 2
    while candidate in used:
        candidate = custom_note_type_key(base, f"import{suffix}")
        suffix += 1
    return candidate


def _convert_note_types(
    payload: Mapping[str, Any],
    current_types: Sequence[NoteType],
    *,
    note_types_update: str = "newer",
) -> tuple[dict[str, str], dict[str, dict[str, Any]], set[str], list[str]]:
    if note_types_update not in {"newer", "always", "never"}:
        raise ImportValidationError("invalid note-type update condition")
    mapping: dict[str, str] = {}
    v1_by_source: dict[str, dict[str, Any]] = {}
    warnings: list[str] = []
    used = {note_type.key for note_type in current_types}
    existing_keys = {note_type.key for note_type in current_types}
    for data in payload.get("note_types", []):
        if not isinstance(data, dict) or "key" not in data:
            raise ImportValidationError("every note type needs a 'key'")
        key = str(data["key"])
        builtin = bool(data.get("builtin", False))
        existing = next(
            (note_type for note_type in current_types if note_type.key == key),
            None,
        )
        if existing is not None and _type_matches(existing, data):
            mapping[key] = key
            v1_by_source[key] = _type_v1(
                data,
                note_type_id=existing.id,
                key=key,
                template_ids=[template.id for template in existing.templates],
            )
            continue
        if existing is not None and note_types_update == "never":
            # Never overwrite a local definition: map the notes onto the
            # existing type and warn instead of creating a differing copy.
            mapping[key] = key
            v1_by_source[key] = _type_v1(
                data,
                note_type_id=existing.id,
                key=key,
                template_ids=[template.id for template in existing.templates],
            )
            warnings.append(
                f"note type {key!r} differs from the local definition; the "
                "local definition was kept"
            )
            continue
        if existing is None:
            compatible = _compatible_type(current_types, data)
            if compatible is not None:
                mapping[key] = compatible.key
                v1_by_source[key] = _type_v1(
                    data,
                    note_type_id=compatible.id,
                    key=compatible.key,
                    template_ids=[
                        template.id for template in compatible.templates
                    ],
                )
                if compatible.name != str(data.get("name") or key):
                    warnings.append(
                        f"note type {key!r} matched the existing "
                        f"{compatible.name!r} by fields; the local type was kept"
                    )
                continue
        if builtin and existing is None:
            raise ImportValidationError(
                f"built-in note type {key!r} is not available in this application"
            )
        if builtin:
            new_key = _unique_key(key, used)
            mapping[key] = new_key
            v1_by_source[key] = _type_v1(
                data, note_type_id=uuid4(), key=new_key
            )
            used.add(new_key)
            warnings.append(
                f"built-in note type {key!r} differs from this application; "
                f"restored as {new_key!r}"
            )
            continue
        new_key = (
            key if existing is None and key not in used else _unique_key(key, used)
        )
        mapping[key] = new_key
        v1_by_source[key] = _type_v1(
            data, note_type_id=uuid4(), key=new_key
        )
        used.add(new_key)
    return mapping, v1_by_source, existing_keys, warnings


def _convert_decks(
    payload: Mapping[str, Any],
    *,
    default_preset_id: str,
    valid_preset_ids: Collection[str] | None = None,
    warnings: list[str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    path_to_id: dict[str, str] = {}
    for data in payload.get("decks", []):
        path = str(data.get("path") or "").strip()
        if not path:
            continue
        path_to_id[path] = str(data.get("deck_id") or uuid4())
    converted: list[dict[str, Any]] = []
    remapped = 0
    for data in payload.get("decks", []):
        path = str(data.get("path") or "").strip()
        if not path:
            continue
        parts = [part for part in path.split("::") if part]
        parent_path = "::".join(parts[:-1])
        preset_id = (
            str(data.get("preset_id")) if data.get("preset_id") else None
        )
        if (
            preset_id is not None
            and valid_preset_ids is not None
            and preset_id not in valid_preset_ids
        ):
            preset_id = None
            remapped += 1
        converted.append(
            {
                "deck_id": path_to_id[path],
                "parent_deck_id": path_to_id.get(parent_path),
                "name": parts[-1] if parts else path,
                "preset_id": preset_id or default_preset_id,
                "retention_override": data.get("retention_override"),
                "branch_importance_tenths": _branch_tenths(data),
                "default_importance_tier": _optional_tier(
                    data.get("default_importance_tier")
                ),
                "new_per_day": data.get("new_per_day"),
                "reviews_per_day": data.get("reviews_per_day"),
                "position": int(data.get("position", 0)),
                "deleted_at": data.get("deleted_at"),
                "created_at": _stamp(payload, data.get("created_at")),
                "updated_at": _stamp(payload, data.get("updated_at")),
            }
        )
    if remapped and warnings is not None:
        warnings.append(
            f"{remapped} deck preset reference(s) were not in the archive; "
            "they use the target default preset"
        )
    return converted, path_to_id


def _preset_rows(payload: Mapping[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for preset in payload.get("presets", []):
        data = dict(preset)
        data.setdefault("created_at", _stamp(payload))
        data.setdefault("updated_at", _stamp(payload))
        rows.append(data)
    return rows


def _settings_row(payload: Mapping[str, Any]) -> dict[str, Any] | None:
    settings = payload.get("settings")
    if not isinstance(settings, dict):
        return None
    return {
        "timezone": str(settings.get("timezone", "UTC")),
        "day_start_hour": int(settings.get("day_start_hour", 4)),
        "default_preset_id": settings.get("default_preset_id"),
        "version": int(settings.get("version", 0)),
    }


def _convert_library_to_v1(
    payload: Mapping[str, Any],
    *,
    current_types: Sequence[NoteType],
    default_preset_id: str,
    note_types_update: str = "newer",
) -> tuple[dict[str, Any], list[str], int]:
    version = int(payload.get("format_version", 2))
    if version not in (2, 3):
        raise UnsupportedFormatVersion(str(version))
    type_mapping, v1_by_source, _existing, warnings = _convert_note_types(
        payload, current_types, note_types_update=note_types_update
    )
    valid_preset_ids = {
        str(preset.get("preset_id"))
        for preset in payload.get("presets", [])
        if preset.get("preset_id")
    }
    deck_rows, path_to_id = _convert_decks(
        payload,
        default_preset_id=default_preset_id,
        valid_preset_ids=valid_preset_ids,
        warnings=warnings,
    )
    template_ids: dict[tuple[str, str], str] = {}
    for source_key, v1 in v1_by_source.items():
        for template in v1["templates"]:
            template_ids[(source_key, template["key"])] = template["template_id"]

    v1_notes: list[dict[str, Any]] = []
    v1_options: list[dict[str, Any]] = []
    v1_cards: list[dict[str, Any]] = []
    v1_definitions: list[dict[str, Any]] = []
    v1_logs: list[dict[str, Any]] = []
    v1_importance: list[dict[str, Any]] = []
    importance_reset = 0
    tag_names: set[str] = set()
    note_ids: dict[str, str] = {}
    card_ids: dict[tuple[str, str, int], str] = {}
    exported = _stamp(payload)

    for index, data in enumerate(payload.get("notes", []), start=1):
        if not isinstance(data, dict):
            raise ImportValidationError(f"note {index} must be an object")
        guid = str(data.get("guid") or uuid4().hex)
        if guid in note_ids:
            raise ImportValidationError(f"duplicate note GUID {guid!r}")
        note_id = str(data.get("note_id") or uuid4())
        note_ids[guid] = note_id
        original_type = str(data.get("note_type"))
        mapped_type = type_mapping.get(original_type)
        if mapped_type is None:
            raise ImportValidationError(
                f"note {index}: unknown note type {original_type!r}"
            )
        deck_path = str(data.get("deck") or "")
        deck_id = path_to_id.get(deck_path)
        if deck_id is None:
            raise ImportValidationError(
                f"note {index}: unknown deck {deck_path!r}"
            )
        fields = data.get("fields") or {}
        if not isinstance(fields, dict):
            raise ImportValidationError(f"note {index}: 'fields' must be an object")
        tag_list = data.get("tags") or []
        if not isinstance(tag_list, list):
            raise ImportValidationError(f"note {index}: 'tags' must be an array")
        tag_names.update(str(tag) for tag in tag_list)
        normalized_tags = [str(tag) for tag in tag_list]
        if version >= 3:
            note_importance = _optional_tier(data.get("importance"))
        else:
            old_priorities = [
                card.get("priority")
                for card in data.get("cards", [])
                if isinstance(card, dict)
                and card.get("priority") is not None
            ]
            importance_reset += len(old_priorities)
            # v2 priorities are discarded and resolve to tier c.
            note_importance = 3 if old_priorities else None
        v1_notes.append(
            {
                "note_id": note_id,
                "guid": guid,
                "note_type": mapped_type,
                "deck_id": deck_id,
                "fields": dict(fields),
                "tags": normalized_tags,
                "importance": note_importance,
                "content_hash": note_content_hash(
                    mapped_type,
                    {str(key): str(value) for key, value in fields.items()},
                    normalized_tags,
                ),
                "revision": int(data.get("revision", 1)),
                "deleted_at": data.get("deleted_at"),
                "deleted_reason": data.get("deleted_reason"),
                "deletion_batch_id": data.get("deletion_batch_id"),
                "created_at": _stamp(payload, data.get("created_at")),
                "updated_at": _stamp(payload, data.get("updated_at")),
            }
        )
        options = data.get("options")
        if isinstance(options, list):
            for position, option in enumerate(options):
                v1_options.append(
                    {
                        "option_id": str(option.get("option_id") or uuid4()),
                        "note_id": note_id,
                        "position": position,
                        "text": str(option.get("text", "")),
                        "is_correct": bool(option.get("is_correct", False)),
                        "deleted_at": None,
                        "created_at": _stamp(payload),
                        "updated_at": _stamp(payload),
                    }
                )
        for card in data.get("cards", []):
            fsrs = card.get("fsrs") or {}
            card_id = str(card.get("card_id") or uuid4())
            template_key = str(card.get("template"))
            ordinal = int(card.get("ordinal", 0))
            card_ids[(guid, template_key, ordinal)] = card_id
            card_created = _stamp(payload, fsrs.get("created_at"))
            card_updated = _stamp(payload, fsrs.get("updated_at"))
            card_preset_id = str(fsrs.get("preset_id") or default_preset_id)
            if (
                valid_preset_ids
                and card_preset_id not in valid_preset_ids
            ):
                card_preset_id = default_preset_id
            v1_cards.append(
                {
                    "card_id": card_id,
                    "preset_id": card_preset_id,
                    "state": int(fsrs.get("state", 0)),
                    "step": fsrs.get("step"),
                    "stability": fsrs.get("stability"),
                    "difficulty": fsrs.get("difficulty"),
                    "due": fsrs.get("due") or exported,
                    "last_review": fsrs.get("last_review"),
                    "created_at": card_created,
                    "updated_at": card_updated,
                    "reps": int(fsrs.get("reps", 0)),
                    "lapses": int(fsrs.get("lapses", 0)),
                    "retention_override": fsrs.get("retention_override"),
                    "version": int(fsrs.get("version", 0)),
                }
            )
            template_id = template_ids.get((original_type, template_key))
            if template_id is None:
                raise ImportValidationError(
                    f"note {index}: unknown template {template_key!r}"
                )
            v1_definitions.append(
                {
                    "card_definition_id": str(uuid4()),
                    "note_id": note_id,
                    "template_id": template_id,
                    "fsrs_card_id": card_id,
                    "ordinal": ordinal,
                    "deleted_at": card.get("deleted_at"),
                    "deleted_reason": card.get("deleted_reason"),
                    "deletion_batch_id": card.get("deletion_batch_id"),
                    "created_at": card_created,
                    "updated_at": card_updated,
                }
            )
            for log in card.get("review_logs", []):
                converted = dict(log)
                converted["card_id"] = card_id
                converted["preset_id"] = str(
                    log.get("preset_id") or card_preset_id
                )
                converted.setdefault("review_time", log.get("reviewed_at"))
                v1_logs.append(converted)

    tag_rows = [
        {
            "tag_id": str(uuid4()),
            "name": name.strip().lower(),
            "created_at": exported,
        }
        for name in sorted(tag_names)
        if name.strip()
    ]

    session_rows: list[dict[str, Any]] = []
    session_item_rows: list[dict[str, Any]] = []
    for session in payload.get("sessions", []):
        data = dict(session)
        data.setdefault("mode", "normal")
        data.setdefault("allow_ahead", False)
        data.setdefault("scope_schema_version", 1)
        data.setdefault("scope_json", {})
        data.setdefault("settings_schema_version", 1)
        data.setdefault("settings_json", {})
        data.setdefault("seed", 0)
        data.setdefault("coverage_json", {})
        data.setdefault("queue_as_of", exported)
        data.setdefault("status", "ended")
        data.setdefault("created_at", exported)
        data.setdefault("updated_at", exported)
        session_rows.append(data)
        for item in data.get("items", []):
            item_data = dict(item)
            item_data["session_id"] = data.get("session_id")
            item_data.setdefault("source_kind", "manual")
            item_data.setdefault("status", "skipped")
            item_data.setdefault("ordinal", 0)
            item_data.setdefault("original_due", exported)
            item_data.setdefault("study_day", exported[:10])
            item_data.setdefault("created_at", exported)
            item_data.setdefault("updated_at", exported)
            if not item_data.get("card_id"):
                reference = item_data.get("card")
                if isinstance(reference, dict):
                    item_data["card_id"] = card_ids.get(
                        (
                            str(reference.get("note_guid")),
                            str(reference.get("template")),
                            int(reference.get("ordinal", 0)),
                        )
                    )
                elif item_data.get("note_guid"):
                    item_data["card_id"] = card_ids.get(
                        (
                            str(item_data["note_guid"]),
                            str(item_data.get("template")),
                            int(item_data.get("ordinal", 0)),
                        )
                    )
            session_item_rows.append(item_data)

    if version >= 3:
        v1_card_ids = {row["card_id"] for row in v1_cards}
        for data in payload.get("card_importance", []):
            card_id = str(data.get("card_id") or "")
            if card_id not in v1_card_ids:
                continue
            tier = _optional_tier(
                data.get("tier", data.get("importance"))
            )
            if tier is None:
                continue
            v1_importance.append(
                {
                    "card_id": card_id,
                    "tier": tier,
                    "updated_at": _stamp(payload, data.get("updated_at")),
                }
            )

    v1 = {
        "format_version": 1,
        "library_schema_version": V1_SCHEMA_VERSION,
        "note_types": list(v1_by_source.values()),
        "note_type_prefs": payload.get("note_type_prefs", []),
        "presets": _preset_rows(payload),
        "user_settings": _settings_row(payload),
        "decks": deck_rows,
        "tags": tag_rows,
        "notes": v1_notes,
        "note_options": v1_options,
        "cards": v1_cards,
        "card_definitions": v1_definitions,
        "review_logs": v1_logs,
        "card_importance": v1_importance,
        "importance_labels": [
            {
                "tier": int(label["tier"]),
                "label": str(label["label"]),
                "value_tenths": int(label["value_tenths"]),
                "updated_at": _stamp(payload, label.get("updated_at")),
            }
            for label in payload.get("importance_labels", [])
            if version >= 3
        ],
        "groups": [
            {
                **group,
                "created_at": _stamp(payload, group.get("created_at")),
                "updated_at": _stamp(payload, group.get("updated_at")),
            }
            for group in payload.get("groups", [])
        ],
        "weight_profiles": [
            {
                **profile,
                "created_at": _stamp(payload, profile.get("created_at")),
                "updated_at": _stamp(payload, profile.get("updated_at")),
            }
            for profile in payload.get("weight_profiles", [])
        ],
        "sessions": session_rows,
        "session_items": session_item_rows,
    }
    return v1, warnings, importance_reset


def restore_library_json(
    session_factory: sessionmaker[Session],
    content_service: ContentService,
    user_id: UserId,
    payload: Mapping[str, Any],
) -> tuple[ImportReport, dict[str, int]]:
    current_types = content_service.list_note_types(
        user_id, include_hidden=True
    )
    settings = payload.get("settings")
    default_preset = (
        settings.get("default_preset_id")
        if isinstance(settings, dict)
        else None
    )
    if not default_preset:
        preset_rows = payload.get("presets") or []
        if not preset_rows:
            raise ImportValidationError("the payload has no scheduling preset")
        default_preset = preset_rows[0].get("preset_id")
    v1, warnings, importance_reset = _convert_library_to_v1(
        payload,
        current_types=current_types,
        default_preset_id=str(default_preset),
    )
    with session_factory() as session:
        if not library_is_empty(session, user_id):
            raise LibraryNotEmpty()
        counts = import_library(session, user_id, v1)
        session.commit()
    report = ImportReport(
        added=int(counts.get("notes", 0)),
        cards_added=int(counts.get("cards", 0)),
        total_rows=len(payload.get("notes", [])),
        warnings=tuple(
            ImportIssue(code="note_type_drift", message=message)
            for message in warnings
        ),
        importance_reset=importance_reset,
    )
    counts["importance_reset"] = importance_reset
    return report, counts


def _note_options(raw: Any) -> tuple[NoteOptionInput, ...] | None:
    if raw is None:
        return None
    if not isinstance(raw, list):
        raise ImportValidationError("'options' must be an array")
    return tuple(
        NoteOptionInput(
            text=str(option.get("text", "")),
            is_correct=bool(option.get("is_correct", False)),
        )
        for option in raw
    )


def merge_library_json(
    session_factory: sessionmaker[Session],
    content_service: ContentService,
    user_id: UserId,
    payload: Mapping[str, Any],
    *,
    existing_notes: str,
    match_scope: str,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    notes_update: str | None = None,
    note_types_update: str = "newer",
) -> tuple[ImportReport, dict[str, int]]:
    if notes_update is not None:
        if notes_update not in {"newer", "always", "never"}:
            raise ImportValidationError("invalid note update condition")
        existing_notes = (
            "ignore" if notes_update == "never" else "update"
        )
    version = int(payload.get("format_version", 2))
    if version not in (2, 3):
        raise UnsupportedFormatVersion(str(version))
    importance_reset = 0
    current_types = content_service.list_note_types(
        user_id, include_hidden=True
    )
    type_mapping, v1_by_source, existing_keys, warnings = _convert_note_types(
        payload, current_types, note_types_update=note_types_update
    )

    to_create = [
        v1
        for source_key, v1 in v1_by_source.items()
        if v1["key"] not in existing_keys
    ]
    if to_create:
        with session_factory() as session:
            for v1 in to_create:
                _insert_imported_note_type(session, user_id, v1)
            session.commit()

    deck_map: dict[str, UUID] = {}
    for data in payload.get("decks", []):
        path = str(data.get("path") or "")
        if path and path not in deck_map:
            deck_map[path] = content_service.ensure_deck_path(user_id, path)

    groups: dict[tuple[str, UUID], list[IncomingNote]] = defaultdict(list)
    for index, note in enumerate(payload.get("notes", []), start=1):
        if not isinstance(note, dict):
            continue
        original_type = str(note.get("note_type"))
        mapped_type = type_mapping.get(original_type)
        if mapped_type is None:
            continue
        deck_path = str(note.get("deck") or "")
        deck_id = deck_map.get(deck_path)
        if deck_id is None:
            deck_id = content_service.ensure_deck_path(user_id, deck_path)
            deck_map[deck_path] = deck_id
        cards_raw = note.get("cards") or []
        first = cards_raw[0] if cards_raw else {}
        fsrs = first.get("fsrs", {}) if isinstance(first, dict) else {}
        fields = note.get("fields") or {}
        if not isinstance(fields, dict):
            continue
        try:
            options = _note_options(note.get("options"))
        except ImportValidationError:
            options = None
        if options == ():
            options = None
        if version >= 3:
            note_importance = _optional_tier(note.get("importance"))
        else:
            old_priorities = [
                card
                for card in cards_raw
                if isinstance(card, dict)
                and card.get("priority") is not None
            ]
            # v2 card priorities are discarded; their notes reset to tier c.
            importance_reset += len(old_priorities)
            note_importance = 3 if old_priorities else None
        groups[(mapped_type, deck_id)].append(
            IncomingNote(
                fields={str(key): str(value) for key, value in fields.items()},
                guid=str(note["guid"]) if note.get("guid") else None,
                tags=tuple(str(tag) for tag in note.get("tags") or []),
                importance=note_importance,
                retention=(
                    fsrs.get("retention_override")
                    if isinstance(fsrs, dict)
                    else None
                ),
                options=options,
                revision=(
                    None
                    if notes_update == "always"
                    else (
                        int(note["revision"])
                        if note.get("revision") is not None
                        else None
                    )
                ),
                content_hash=note.get("content_hash"),
                row=index,
            )
        )

    report = ImportReport()
    for (note_type_key, deck_id), items in groups.items():
        part = import_notes(
            content_service,
            user_id,
            NoteImportOptions(
                note_type_key=note_type_key,
                deck_id=deck_id,
                existing_notes=existing_notes,
                match_scope=match_scope,
                tag_all=tag_all,
                tag_updated=tag_updated,
                stored_choices=True,
                update_only_if_newer=notes_update == "newer",
            ),
            items,
        )
        report = report.merge(part)

    warning_messages = list(warnings)
    card_importance_rows = payload.get("card_importance") or []
    if card_importance_rows:
        warning_messages.append(
            f"{len(card_importance_rows)} card importance override(s) were not "
            "imported in merge mode"
        )
    if payload.get("sessions") or payload.get("groups") or payload.get("weight_profiles"):
        warning_messages.append(
            "scheduling, review history, groups, and weight profiles were not "
            "imported in merge mode"
        )
    report = ImportReport(
        added=report.added,
        updated=report.updated,
        unchanged=report.unchanged,
        ignored=report.ignored,
        skipped=report.skipped,
        total_rows=report.total_rows,
        cards_added=report.cards_added,
        errors=report.errors,
        warnings=(
            *report.warnings,
            *(
                ImportIssue(code="merge_warning", message=message)
                for message in warning_messages
            ),
        ),
        errors_total=report.errors_total,
        importance_reset=importance_reset,
        cancelled=report.cancelled,
        details=report.details,
    )
    counts = {
        "notes": report.added + report.updated,
        "cards": report.cards_added,
        "importance_reset": importance_reset,
        "card_importance_ignored": len(card_importance_rows),
    }
    return report, counts
