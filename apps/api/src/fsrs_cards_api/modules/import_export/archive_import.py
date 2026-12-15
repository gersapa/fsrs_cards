"""`.fsz` archive import: inspect, restore, and merge."""

from __future__ import annotations

import zipfile
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.assistant.models import (
    assistant_proposal_batches,
    assistant_proposal_events,
    assistant_proposal_items,
)
from fsrs_cards_api.infrastructure.content.models import (
    browser_settings,
    card_burials,
    card_flags,
    card_importance,
    card_schedule_changes,
    card_skips,
    card_suspensions,
    importance_labels,
    note_options,
    preset_optimizations,
    preset_options,
    retention_options,
    review_rating_keys,
    revision_simulator_defaults,
    suggestion_settings,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
    user_settings,
)
from fsrs_cards_api.infrastructure.import_export.export_v2 import (
    _is_field_based_mc,
)
from fsrs_cards_api.infrastructure.import_export.library import (
    _preset_dict,
    import_library,
)
from fsrs_cards_api.infrastructure.reviews.models import (
    card_presentation_options,
    card_presentations,
)
from fsrs_cards_api.infrastructure.sessions.models import (
    review_session_items,
    review_sessions,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.media_references import (
    rewrite_media_fields,
    rewrite_media_refs,
)

from . import archive as fmt
from . import zip_guard
from .archive_media import ingest_archive_media
from .errors import (
    ArchiveCancelled,
    ArchiveFormatError,
    ArchiveTooLarge,
    ArchiveValidationError,
    LibraryNotEmpty,
)
from .library_json import (
    _convert_library_to_v1,
    library_is_empty,
    merge_library_json,
)
from .notes import ImportIssue, ImportReport
from .progress import ProgressReporter


@dataclass
class LoadedArchive:
    archive: zipfile.ZipFile
    manifest: fmt.ParsedManifest
    infos: dict[str, zipfile.ZipInfo]
    root_prefix: str

    def close(self) -> None:
        self.archive.close()


@dataclass(frozen=True, slots=True)
class ArchiveInspection:
    manifest: fmt.ParsedManifest
    container_size: int
    can_restore: bool
    sections: tuple[fmt.SectionMeta, ...]
    media_count: int
    media_bytes: int
    notes_preview: tuple[dict[str, Any], ...]
    warnings: tuple[str, ...]


_SECTION_TABLES = {
    "presets": presets,
    "preset_options": preset_options,
    "preset_optimizations": preset_optimizations,
    "user_settings": user_settings,
    "cards": cards,
    "review_logs": review_logs,
    "note_options": note_options,
    "card_importance": card_importance,
    "importance_labels": importance_labels,
    "card_flags": card_flags,
    "card_suspensions": card_suspensions,
    "card_burials": card_burials,
    "card_skips": card_skips,
    "card_schedule_changes": card_schedule_changes,
    "review_sessions": review_sessions,
    "review_session_items": review_session_items,
    "card_presentations": card_presentations,
    "card_presentation_options": card_presentation_options,
    "assistant_proposal_batches": assistant_proposal_batches,
    "assistant_proposal_items": assistant_proposal_items,
    "assistant_proposal_events": assistant_proposal_events,
    "retention_options": retention_options,
    "review_rating_keys": review_rating_keys,
    "browser_settings": browser_settings,
    "suggestion_settings": suggestion_settings,
    "revision_simulator_defaults": revision_simulator_defaults,
}

_EXTRA_SECTIONS = (
    "preset_options",
    "preset_optimizations",
    "card_flags",
    "card_suspensions",
    "card_burials",
    "card_skips",
    "card_schedule_changes",
    "card_presentations",
    "card_presentation_options",
    "assistant_proposal_batches",
    "assistant_proposal_items",
    "assistant_proposal_events",
    "retention_options",
    "review_rating_keys",
    "browser_settings",
    "suggestion_settings",
    "revision_simulator_defaults",
)


_LEARNING_SECTIONS = frozenset(
    {
        "cards",
        "review_logs",
        "review_sessions",
        "review_session_items",
        "card_flags",
        "card_suspensions",
        "card_burials",
        "card_skips",
        "card_schedule_changes",
        "card_presentations",
        "card_presentation_options",
        "preset_optimizations",
        "assistant_proposal_batches",
        "assistant_proposal_items",
        "assistant_proposal_events",
        }
)


def _fresh_fsrs(fsrs: Mapping[str, Any]) -> dict[str, Any]:
    """A new card's state, keeping only identity and presentation choices."""
    return {
        "preset_id": fsrs.get("preset_id"),
        "state": 0,
        "step": 0,
        "stability": None,
        "difficulty": None,
        "due": None,
        "last_review": None,
        "created_at": fsrs.get("created_at"),
        "updated_at": fsrs.get("updated_at"),
        "reps": 0,
        "lapses": 0,
        "retention_override": fsrs.get("retention_override"),
        "version": 0,
    }


def _strip_learning_progress(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Content-only restore: fresh cards, no review history or sessions."""
    notes: list[dict[str, Any]] = []
    for note in payload.get("notes", []):
        cards = [
            {
                **card,
                "review_logs": [],
                "fsrs": _fresh_fsrs(card.get("fsrs") or {}),
            }
            for card in note.get("cards", [])
        ]
        notes.append({**note, "cards": cards})
    stripped = {**payload, "notes": notes}
    stripped.pop("sessions", None)
    stripped.pop("groups", None)
    stripped.pop("weight_profiles", None)
    return stripped


def load_archive(fileobj: Any) -> LoadedArchive:
    """Open and validate the archive structure without writing anything."""
    archive, size = zip_guard.open_zip(
        fileobj,
        size_limit=fmt.MAX_ARCHIVE_BYTES,
        fail=ArchiveFormatError,
        too_large=ArchiveTooLarge,
    )
    try:
        infos = zip_guard.collect_entries(
            archive,
            max_entries=fmt.MAX_ARCHIVE_ENTRIES,
            max_uncompressed=fmt.MAX_ARCHIVE_UNCOMPRESSED_BYTES,
            max_ratio=fmt.MAX_COMPRESSION_RATIO,
            fail=ArchiveFormatError,
        )
        root = zip_guard.root_prefix(infos, fail=ArchiveFormatError)
        relative = {name[len(root):]: info for name, info in infos.items()}
        manifest_info = relative.get("manifest.json")
        if manifest_info is None:
            raise ArchiveFormatError("The archive has no manifest.json.")
        try:
            payload = zip_guard.read_json(
                archive, manifest_info, fmt.MAX_MANIFEST_BYTES
            )
            manifest = fmt.parse_manifest(
                payload, supported_schema=_library_schema_version()
            )
        except (ValueError, TypeError) as exc:
            raise ArchiveFormatError(str(exc)) from exc
        declared = {meta.path for meta in manifest.sections}
        for meta in manifest.sections:
            if not zip_guard.safe_relative(meta.path):
                raise ArchiveFormatError(
                    f"Unsafe section path {meta.path!r}."
                )
            if meta.path not in relative:
                raise ArchiveFormatError(
                    f"Section {meta.name!r} part {meta.part} is missing."
                )
        for entry in manifest.media:
            if entry.path is None:
                continue
            if not zip_guard.safe_relative(entry.path):
                raise ArchiveFormatError(
                    f"Unsafe media path {entry.path!r}."
                )
            if entry.path not in relative:
                raise ArchiveFormatError(
                    f"Media entry {entry.path!r} is listed but missing."
                )
        ignored = [
            name
            for name in relative
            if name != "manifest.json"
            and name not in declared
            and not name.startswith("media/")
        ]
        warnings = list(manifest.warnings)
        warnings.extend(f"Ignored unknown archive entry {name!r}." for name in ignored)
        manifest = fmt.ParsedManifest(
            format_version=manifest.format_version,
            schema_version=manifest.schema_version,
            exported_at=manifest.exported_at,
            mode=manifest.mode,
            kind=manifest.kind,
            scope=manifest.scope,
            media_included=manifest.media_included,
            sections=manifest.sections,
            media=manifest.media,
            counts=manifest.counts,
            warnings=tuple(warnings),
            split_set=manifest.split_set,
        )
        return LoadedArchive(
            archive=archive,
            manifest=manifest,
            infos=relative,
            root_prefix=root,
        )
    except BaseException:
        archive.close()
        raise


def inspect_archive(
    loaded: LoadedArchive,
    session_factory: sessionmaker[Session],
    user_id: UserId,
) -> ArchiveInspection:
    manifest = loaded.manifest
    with session_factory() as session:
        can_restore = library_is_empty(session, user_id)
    preview: list[dict[str, Any]] = []
    first_notes = sorted(
        (item for item in manifest.sections if item.name == "notes"),
        key=lambda item: item.part,
    )[:1]
    for meta in first_notes:
        try:
            rows = fmt.read_section(
                loaded.archive, meta, prefix=loaded.root_prefix
            )
        except ValueError as exc:
            raise ArchiveValidationError(str(exc)) from exc
        for row in rows[:5]:
            fields = row.get("fields") or {}
            values = fields.get("values") if isinstance(fields, Mapping) else None
            if isinstance(values, Mapping):
                fields = values
            first_field = next(
                (str(value) for value in fields.values() if value), ""
            ) if isinstance(fields, Mapping) else ""
            preview.append(
                {
                    "note_type": row.get("note_type_key"),
                    "deck": row.get("deck_path"),
                    "first_field": first_field[:200],
                    "tags": list(row.get("tags") or [])[:10],
                }
            )
    return ArchiveInspection(
        manifest=manifest,
        container_size=_container_size(loaded),
        can_restore=can_restore,
        sections=manifest.sections,
        media_count=len(manifest.media),
        media_bytes=sum(entry.byte_size for entry in manifest.media if entry.path),
        notes_preview=tuple(preview),
        warnings=manifest.warnings,
    )


def restore_archive(
    session_factory: sessionmaker[Session],
    content_service: ContentService,
    media_service: MediaService,
    user_id: UserId,
    loaded: LoadedArchive,
    *,
    reporter: ProgressReporter | None = None,
    include_learning_progress: bool = True,
    target_default_preset_id: UUID | None = None,
    note_types_update: str = "newer",
) -> tuple[ImportReport, dict[str, int]]:
    read_sections = _read_sections(loaded, reporter)
    with session_factory() as session:
        if not library_is_empty(session, user_id):
            raise LibraryNotEmpty()
    sections = read_sections
    extra_sections = (
        read_sections
        if include_learning_progress
        else {
            name: rows
            for name, rows in read_sections.items()
            if name not in _LEARNING_SECTIONS
        }
    )
    media_map = ingest_archive_media(
        loaded.archive,
        loaded.manifest.media,
        media_service=media_service,
        user_id=user_id,
        preserve_ids=True,
        strict=True,
        reporter=reporter,
        root_prefix=loaded.root_prefix,
    )
    payload = _build_payload(loaded, sections, media_map.remap)
    if not include_learning_progress:
        payload = _strip_learning_progress(payload)
    current_types = content_service.list_note_types(user_id, include_hidden=True)
    extra_warnings: list[str] = []
    try:
        default_preset = _default_preset_id(payload)
    except ArchiveValidationError:
        if target_default_preset_id is None:
            raise
        default_preset = str(target_default_preset_id)
        extra_warnings.append(
            "The archive has no scheduling preset; decks use the target "
            "default preset."
        )
    else:
        if not payload.get("presets") and target_default_preset_id is not None:
            default_preset = str(target_default_preset_id)
    if not include_learning_progress:
        extra_warnings.append(
            "Learning progress was not restored; cards start fresh with no "
            "review history."
        )
    if not payload.get("presets"):
        # Archives exported without presets still need the target's default
        # preset so decks and settings keep valid references.
        presets = list(content_service.list_presets(user_id))
        target = next(
            (
                preset
                for preset in presets
                if str(preset.id) == str(default_preset)
            ),
            presets[0] if presets else None,
        )
        if target is None:
            raise ArchiveValidationError(
                "The archive has no scheduling preset and the library has no "
                "default preset."
            )
        payload["presets"] = [_preset_dict(target)]
        settings = payload.get("settings")
        if not isinstance(settings, dict):
            settings = {}
        settings["default_preset_id"] = str(target.id)
        payload["settings"] = settings
        extra_warnings.append(
            "The archive has no scheduling preset; decks use the target "
            "default preset."
        )
    v1, warnings, importance_reset = _convert_library_to_v1(
        payload,
        current_types=current_types,
        default_preset_id=str(default_preset),
        note_types_update=note_types_update,
    )
    if reporter is not None:
        reporter.phase(
            "notes", total=len(payload.get("notes", [])), processed=0
        )
    with session_factory() as session:
        if not library_is_empty(session, user_id):
            raise LibraryNotEmpty()
        _delete_extras(session, user_id)
        counts = import_library(session, user_id, v1)
        _insert_extras(
            session, user_id, extra_sections, media_remap=media_map.remap
        )
        session.commit()
    if reporter is not None:
        reporter.advance(len(payload.get("notes", [])))
    report = ImportReport(
        added=int(counts.get("notes", 0)),
        cards_added=int(counts.get("cards", 0)),
        total_rows=len(payload.get("notes", [])),
        warnings=tuple(
            ImportIssue(code="note_type_drift", message=message)
            for message in (*warnings, *extra_warnings)
        ),
        importance_reset=importance_reset,
    )
    counts = {
        **counts,
        "media_created": media_map.counts.get("created", 0),
        "media_reused": media_map.counts.get("reused", 0),
        "media_remapped": media_map.counts.get("remapped", 0),
        "importance_reset": importance_reset,
    }
    return report, counts


def merge_archive(
    session_factory: sessionmaker[Session],
    content_service: ContentService,
    media_service: MediaService,
    user_id: UserId,
    loaded: LoadedArchive,
    *,
    existing_notes: str,
    match_scope: str,
    tag_all: tuple[str, ...],
    tag_updated: tuple[str, ...],
    reporter: ProgressReporter | None = None,
    notes_update: str | None = None,
    note_types_update: str = "newer",
) -> tuple[ImportReport, dict[str, int]]:
    sections = _read_sections(loaded, reporter)
    media_map = ingest_archive_media(
        loaded.archive,
        loaded.manifest.media,
        media_service=media_service,
        user_id=user_id,
        preserve_ids=False,
        strict=False,
        reporter=reporter,
        root_prefix=loaded.root_prefix,
    )
    payload = _build_payload(loaded, sections, media_map.remap)
    field_mc_types = {
        str(row.get("key"))
        for row in payload.get("note_types", [])
        if _is_field_based_mc(row)
    }
    all_notes = payload.get("notes", [])
    deleted_notes = sum(
        1 for note in all_notes if note.get("deleted_at") is not None
    )
    payload["notes"] = [
        {
            **note,
            "options": (
                []
                if note.get("note_type") in field_mc_types
                else note.get("options") or []
            ),
        }
        for note in all_notes
        if note.get("deleted_at") is None
    ]
    if reporter is not None:
        reporter.phase(
            "notes", total=len(payload["notes"]), processed=0
        )
    report, counts = merge_library_json(
        session_factory,
        content_service,
        user_id,
        payload,
        existing_notes=existing_notes,
        match_scope=match_scope,
        tag_all=tag_all,
        tag_updated=tag_updated,
        notes_update=notes_update,
        note_types_update=note_types_update,
    )
    if reporter is not None:
        reporter.advance(len(payload["notes"]))
    warnings = list(report.warnings)
    if deleted_notes:
        warnings.append(
            ImportIssue(
                code="merge_deleted_skipped",
                message=(
                    f"{deleted_notes} soft-deleted notes were not merged; "
                    "restore the archive into an empty library to keep them."
                ),
            )
        )
    for path, reason in media_map.invalid:
        warnings.append(
            ImportIssue(code="invalid_media", message=f"{path}: {reason}", field=path)
        )
    for media_id in (
        media_map.missing if loaded.manifest.media_included else ()
    ):
        warnings.append(
            ImportIssue(
                code="media_missing",
                message=f"Media {media_id} has no bytes in this archive.",
                field=str(media_id),
            )
        )
    counts = {
        **counts,
        "media_created": media_map.counts.get("created", 0),
        "media_reused": media_map.counts.get("reused", 0),
        "media_remapped": media_map.counts.get("remapped", 0),
    }
    from dataclasses import replace

    return replace(report, warnings=tuple(warnings)), counts


def _read_sections(
    loaded: LoadedArchive,
    reporter: ProgressReporter | None,
) -> dict[str, list[dict[str, Any]]]:
    names = sorted({meta.name for meta in loaded.manifest.sections})
    if reporter is not None:
        reporter.phase("reading", total=len(names), processed=0)
    sections: dict[str, list[dict[str, Any]]] = {}
    for index, name in enumerate(names, start=1):
        if reporter is not None and reporter.cancelled:
            raise ArchiveCancelled()
        try:
            rows: list[dict[str, Any]] = []
            for meta in sorted(
                (item for item in loaded.manifest.sections if item.name == name),
                key=lambda item: item.part,
            ):
                rows.extend(
                    fmt.read_section(
                        loaded.archive, meta, prefix=loaded.root_prefix
                    )
                )
        except ValueError as exc:
            raise ArchiveValidationError(str(exc)) from exc
        sections[name] = rows
        if reporter is not None:
            reporter.advance(index, current=name)
    return sections


def _dropped_card_ids(
    sections: Mapping[str, list[dict[str, Any]]],
) -> set[str]:
    definitions = [
        _decode("card_definitions", row)
        for row in sections.get("card_definitions", [])
    ]
    kept = {
        str(item.get("fsrs_card_id"))
        for item in _unique_definitions(definitions)
    }
    return {
        str(item.get("fsrs_card_id"))
        for item in definitions
        if str(item.get("fsrs_card_id")) not in kept
    }


def _build_payload(
    loaded: LoadedArchive,
    sections: Mapping[str, list[dict[str, Any]]],
    media_remap: Mapping[UUID, UUID],
) -> dict[str, Any]:
    manifest = loaded.manifest
    notes = [_decode("notes", row) for row in sections.get("notes", [])]
    cards = [_decode("cards", row) for row in sections.get("cards", [])]
    definitions = [
        _decode("card_definitions", row)
        for row in sections.get("card_definitions", [])
    ]
    logs = [_decode("review_logs", row) for row in sections.get("review_logs", [])]
    options = [_decode("note_options", row) for row in sections.get("note_options", [])]
    legacy = manifest.format_version < 3
    if legacy:
        # Only used to count the discarded v1/v2 priorities; the values never
        # become importance tiers.
        priorities = {
            str(row.get("card_id")): int(row.get("priority", 3))
            for row in (
                _decode("card_priorities", item)
                for item in sections.get("card_priorities", [])
            )
        }
    else:
        priorities = {}
    card_importance_rows = [
        _decode("card_importance", row)
        for row in sections.get("card_importance", [])
    ]
    importance_label_rows = [
        _decode("importance_labels", row)
        for row in sections.get("importance_labels", [])
    ]
    logs_by_card: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for log in logs:
        logs_by_card[str(log["card_id"])].append(log)
    cards_by_id = {str(card["card_id"]): card for card in cards}
    options_by_note: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for option in options:
        if option.get("deleted_at") is None:
            options_by_note[str(option["note_id"])].append(option)
    definitions_by_note: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for definition in _unique_definitions(definitions):
        definitions_by_note[str(definition["note_id"])].append(definition)

    payload_notes: list[dict[str, Any]] = []
    for note in notes:
        note_id = str(note["note_id"])
        fields = note.get("fields") or {}
        if media_remap:
            fields = rewrite_media_fields(
                fields if isinstance(fields, Mapping) else {},
                media_remap,
            )
        nested_cards: list[dict[str, Any]] = []
        for definition in definitions_by_note.get(note_id, []):
            card_id = str(definition["fsrs_card_id"])
            card = cards_by_id.get(card_id)
            if card is None:
                continue
            fsrs = {
                key: value
                for key, value in card.items()
                if key not in ("card_id", "user_id")
            }
            nested_cards.append(
                {
                    "card_id": card_id,
                    "template": definition.get("template_key"),
                    "ordinal": definition.get("ordinal", 0),
                    "deleted_at": definition.get("deleted_at"),
                    "deleted_reason": definition.get("deleted_reason"),
                    "deletion_batch_id": definition.get(
                        "deletion_batch_id"
                    ),
                    **(
                        {"priority": priorities[card_id]}
                        if legacy and card_id in priorities
                        else {}
                    ),
                    "fsrs": fsrs,
                    "review_logs": logs_by_card.get(card_id, []),
                }
            )
        payload_notes.append(
            {
                "note_id": note_id,
                "guid": note["guid"],
                "note_type": note.get("note_type_key"),
                "deck": note.get("deck_path") or "",
                "fields": fields,
                "tags": note.get("tags") or [],
                "importance": None if legacy else note.get("importance"),
                "options": [
                    {
                        "option_id": option["option_id"],
                        "text": (
                            rewrite_media_refs(
                                str(option.get("text", "")), media_remap
                            )
                            if media_remap
                            else option.get("text", "")
                        ),
                        "is_correct": bool(option.get("is_correct")),
                    }
                    for option in options_by_note.get(note_id, [])
                ],
                "revision": note.get("revision", 1),
                "content_hash": note.get("content_hash", ""),
                "deleted_at": note.get("deleted_at"),
                "deleted_reason": note.get("deleted_reason"),
                "deletion_batch_id": note.get("deletion_batch_id"),
                "created_at": note.get("created_at"),
                "updated_at": note.get("updated_at"),
                "cards": nested_cards,
            }
        )

    sessions: list[dict[str, Any]] = []
    items_by_session: dict[str, list[dict[str, Any]]] = defaultdict(list)
    dropped = _dropped_card_ids(sections)
    for item in sections.get("review_session_items", []):
        decoded = _decode("review_session_items", item)
        if str(decoded.get("card_id")) in dropped:
            continue
        items_by_session[str(decoded["session_id"])].append(decoded)
    for row in sections.get("review_sessions", []):
        session = _decode("review_sessions", row)
        sessions.append(
            {
                **session,
                "items": items_by_session.get(str(session["session_id"]), []),
            }
        )

    payload: dict[str, Any] = {
        "format": "fsrs-cards",
        "format_version": 3 if not legacy else 2,
        "schema_version": manifest.schema_version,
        "exported_at": manifest.exported_at,
        "note_types": [
            _decode("note_types", row) for row in sections.get("note_types", [])
        ],
        "note_type_prefs": [
            _decode("note_type_prefs", row)
            for row in sections.get("note_type_prefs", [])
        ],
        "presets": [
            _decode("presets", row) for row in sections.get("presets", [])
        ],
        "settings": (
            _decode("user_settings", sections["user_settings"][0])
            if sections.get("user_settings")
            else {}
        ),
        "decks": [
            _decode("decks", row) for row in sections.get("decks", [])
        ],
        "notes": payload_notes,
        "groups": [
            _decode("groups", row) for row in sections.get("groups", [])
        ],
        "weight_profiles": [
            _decode("weight_profiles", row)
            for row in sections.get("weight_profiles", [])
        ],
        "card_importance": [
            {
                "card_id": str(row.get("card_id")),
                "tier": int(row.get("tier", 3)),
                "updated_at": row.get("updated_at"),
            }
            for row in card_importance_rows
        ],
        "importance_labels": [
            {
                "tier": int(row.get("tier", 3)),
                "label": row.get("label"),
                "value_tenths": int(row.get("value_tenths", 20)),
                "updated_at": row.get("updated_at"),
            }
            for row in importance_label_rows
        ],
        "sessions": sessions,
    }
    return payload


def _decode(section: str, row: Mapping[str, Any]) -> dict[str, Any]:
    """Payload rows keep ISO strings; the Library JSON converters parse them."""
    return dict(row)


def _decode_extra(section: str, row: Mapping[str, Any]) -> dict[str, Any]:
    table = _SECTION_TABLES.get(section)
    if table is None:
        return dict(row)
    return fmt.decode_row(table, row)


def _unique_definitions(
    definitions: Sequence[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Keep one definition per (note, template key, ordinal).

    A library can hold several definitions for the same note/template/ordinal
    when a template was edited: the old rows are soft-deleted and still point at
    the old template id. Restoring remaps all of them to one target template, so
    the storage unique key would collide. Prefer the active definition, then the
    newest, and drop the superseded rows with their cards and logs.
    """
    groups: dict[tuple[str, str, int], list[dict[str, Any]]] = defaultdict(list)
    for definition in definitions:
        groups[
            (
                str(definition.get("note_id")),
                str(definition.get("template_key") or ""),
                int(definition.get("ordinal", 0)),
            )
        ].append(definition)
    chosen: list[dict[str, Any]] = []
    for items in groups.values():
        active = [item for item in items if item.get("deleted_at") is None]
        pool = active or items
        chosen.append(
            max(
                pool,
                key=lambda item: (
                    str(item.get("created_at") or ""),
                    str(item.get("card_definition_id") or ""),
                ),
            )
        )
    return chosen


def _default_preset_id(payload: Mapping[str, Any]) -> str:
    settings = payload.get("settings")
    if isinstance(settings, Mapping) and settings.get("default_preset_id"):
        return str(settings["default_preset_id"])
    presets = payload.get("presets") or []
    if presets:
        return str(presets[0]["preset_id"])
    raise ArchiveValidationError("The archive has no scheduling preset.")


def _delete_extras(session: Session, user_id: UserId) -> None:
    session.execute(
        delete(card_presentation_options).where(
            card_presentation_options.c.presentation_id.in_(
                select(card_presentations.c.presentation_id).where(
                    card_presentations.c.user_id == user_id
                )
            )
        )
    )
    for table in (
        assistant_proposal_events,
        assistant_proposal_items,
        assistant_proposal_batches,
        card_presentation_options,
        card_presentations,
        card_schedule_changes,
        card_burials,
        card_skips,
        card_suspensions,
        card_flags,
        preset_optimizations,
        preset_options,
        retention_options,
        review_rating_keys,
        browser_settings,
        suggestion_settings,
        revision_simulator_defaults,
    ):
        if "user_id" in table.c:
            session.execute(delete(table).where(table.c.user_id == user_id))


def _insert_extras(
    session: Session,
    user_id: UserId,
    sections: Mapping[str, list[dict[str, Any]]],
    *,
    media_remap: Mapping[UUID, UUID] | None = None,
) -> None:
    dropped = _dropped_card_ids(sections)
    kept_presentations = {
        str(row.get("presentation_id"))
        for row in sections.get("card_presentations", [])
        if str(row.get("card_id")) not in dropped
    }
    for name in _EXTRA_SECTIONS:
        rows = sections.get(name) or []
        if not rows:
            continue
        table = _SECTION_TABLES[name]
        values: list[dict[str, Any]] = []
        for row in rows:
            data = _decode_extra(name, row)
            if (
                media_remap
                and name == "card_presentation_options"
                and isinstance(data.get("text"), str)
            ):
                data["text"] = rewrite_media_refs(data["text"], media_remap)
            if str(data.get("card_id")) in dropped:
                continue
            if (
                name == "card_presentation_options"
                and str(data.get("presentation_id")) not in kept_presentations
            ):
                continue
            if "user_id" in table.c:
                data["user_id"] = user_id
            values.append(
                {key: value for key, value in data.items() if key in table.c}
            )
        if values:
            session.execute(insert(table), values)


def _container_size(loaded: LoadedArchive) -> int:
    infos = loaded.infos.values()
    return sum(info.file_size for info in infos)


def _library_schema_version() -> int:
    from fsrs_cards_api.infrastructure.database.schema import (
        EXPECTED_SCHEMA_VERSION,
    )

    return EXPECTED_SCHEMA_VERSION
