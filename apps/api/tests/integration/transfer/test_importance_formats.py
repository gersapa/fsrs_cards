"""Importance tiers across the v3 transfer formats and v1/v2 resets."""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from pathlib import Path
from typing import Any

import pytest

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.import_export.library import _branch_tenths
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    ImportanceLabel,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.errors import ImportValidationError
from fsrs_cards_api.modules.import_export.fszc import import_container
from fsrs_cards_api.modules.import_export.notes import NoteImportOptions
from fsrs_cards_api.modules.import_export.service import TransferService
from tests.support import API_ROOT, sqlite_url, upgrade

_ARCHIVE_REPO_PATH = (
    API_ROOT.parents[1]
    / "docs"
    / "tasks"
    / "handoffs"
    / "2026-11-24-fszc-v3-webscrapbook.md"
)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Importance formats",
        preset_id=preset_id,
    )


def _new_context(tmp_path: Path, name: str):
    url = sqlite_url(tmp_path / name)
    upgrade(url)
    context = create_app_context(database_url=url, environment="test")
    user = context.local_profile_id()
    context.content_service.ensure_defaults(user)
    return context, user


def test_library_json_v3_round_trips_importance(
    content: ContentService,
    user: object,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user)
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck.id,
        branch_importance_tenths=70,
        default_importance_tier=2,
        change_default_importance_tier=True,
    )
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Important", "back": "Answer"},
            importance_tier=1,
        ),
    )
    content.set_card_importance(
        user, note.cards[0].card.id, 2  # type: ignore[arg-type]
    )
    content.save_importance_labels(
        user,  # type: ignore[arg-type]
        (
            ImportanceLabel(1, "Critical", 95),
            ImportanceLabel(2, "High", 60),
            ImportanceLabel(3, "Low", 10),
        ),
    )

    payload = transfer.export_json(user)  # type: ignore[arg-type]
    assert payload["format_version"] == 3
    assert payload["notes"][0]["importance"] == 1
    exported_deck = next(
        row for row in payload["decks"] if row["name"] == "Importance formats"
    )
    assert exported_deck["branch_importance_tenths"] == 70
    assert exported_deck["default_importance_tier"] == 2
    assert payload["card_importance"] == [
        {
            "card_id": str(note.cards[0].card.id),
            "tier": 2,
            "updated_at": payload["card_importance"][0]["updated_at"],
        }
    ]
    assert {
        label["label"]: label["value_tenths"]
        for label in payload["importance_labels"]
    } == {"Critical": 95, "High": 60, "Low": 10}

    target, target_user = _new_context(tmp_path, "library-v3.sqlite")
    try:
        mode, report, counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert mode == "restore"
        assert report.importance_reset == 0
        assert counts["importance_reset"] == 0
        restored = target.content_service.list_notes(target_user).items[0]
        assert restored.note.importance == 1
        assert restored.cards[0].importance == 2
        restored_deck = next(
            deck
            for deck in target.content_service.list_decks(target_user)
            if deck.name.startswith("Importance formats")
        )
        assert restored_deck.branch_importance_tenths == 70
        assert restored_deck.default_importance_tier == 2
        labels = {
            label.tier: label.label
            for label in target.content_service.get_importance_labels(
                target_user
            )
        }
        assert labels == {1: "Critical", 2: "High", 3: "Low"}
    finally:
        target.dispose()


def test_legacy_branch_importance_clamps_to_the_new_scale() -> None:
    assert _branch_tenths({"priority_weight": 0}) == 10
    assert _branch_tenths({"priority_weight": 1}) == 10
    assert _branch_tenths({"priority_weight": 9}) == 10
    assert _branch_tenths({"priority_weight": 50}) == 50
    assert _branch_tenths({"priority_weight": 100}) == 99
    assert _branch_tenths({"branch_importance_tenths": 80}) == 80


def test_library_json_rejects_non_monotonic_importance_labels(
    content: ContentService,
    user: object,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    by_tier = {
        label["tier"]: label for label in payload["importance_labels"]
    }
    # a must stay greater than b; swap their values to break the ordering.
    by_tier[1]["value_tenths"], by_tier[2]["value_tenths"] = (
        by_tier[2]["value_tenths"],
        by_tier[1]["value_tenths"],
    )

    target, target_user = _new_context(tmp_path, "library-nonmonotonic.sqlite")
    try:
        with pytest.raises(ImportValidationError):
            target.transfer_service.import_library_json(
                target_user,
                content=json.dumps(payload),
                mode="restore",
                existing_notes="update",
                match_scope="notetype",
                tag_all=(),
                tag_updated=(),
            )
    finally:
        target.dispose()


def test_library_json_v2_resets_card_priorities(
    content: ContentService,
    user: object,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user)
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Old", "back": "Priority"},
            importance_tier=1,
        ),
    )
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    payload["format_version"] = 2
    payload.pop("card_importance", None)
    payload.pop("importance_labels", None)
    for row in payload["notes"]:
        row.pop("importance", None)
        for card in row["cards"]:
            card["priority"] = 4

    target, target_user = _new_context(tmp_path, "library-v2.sqlite")
    try:
        _mode, report, counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert report.importance_reset == len(note.cards)
        assert counts["importance_reset"] == len(note.cards)
        restored = target.content_service.list_notes(target_user).items[0]
        assert restored.note.importance == 3
        assert restored.cards[0].importance == 3
    finally:
        target.dispose()


def _section_rows(archive: zipfile.ZipFile, name: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for entry in archive.namelist():
        if entry.startswith(f"sections/{name}") and entry.endswith(".json"):
            rows.extend(json.loads(archive.read(entry)))
    return rows


def test_fsz_v3_round_trips_importance(
    content: ContentService,
    user: object,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck.id,
        branch_importance_tenths=80,
        default_importance_tier=1,
        change_default_importance_tier=True,
    )
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Archive", "back": "Importance"},
            importance_tier=2,
        ),
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        names = set(archive.namelist())
        assert manifest["format_version"] == 3
        assert "sections/card_importance.json" in names
        assert "sections/importance_labels.json" in names
        assert _section_rows(archive, "notes")[0]["importance"] == 2
        deck_row = next(
            row
            for row in _section_rows(archive, "decks")
            if row["deck_id"] == str(deck.id)
        )
        assert deck_row["branch_importance_tenths"] == 80
        assert deck_row["default_importance_tier"] == 1

    target, target_user = _new_context(tmp_path, "fsz-v3.sqlite")
    try:
        _mode, report, _counts = target.transfer_service.import_fsz(
            target_user,
            io.BytesIO(data),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert report.errors == ()
        assert report.importance_reset == 0
        restored = target.content_service.list_notes(target_user).items[0]
        assert restored.note.importance == 2
        restored_deck = target.content_service.list_decks(target_user)[0]
        assert restored_deck.branch_importance_tenths == 80
        assert restored_deck.default_importance_tier == 1
    finally:
        target.dispose()


def _downgrade_to_v2(data: bytes) -> bytes:
    """Rewrite a v3 archive as a v2 archive with old priority sections."""
    source = zipfile.ZipFile(io.BytesIO(data))
    manifest = json.loads(source.read("manifest.json"))
    notes = _section_rows(source, "notes")
    card_importance = _section_rows(source, "card_importance")
    priority_rows = [
        {
            "card_id": row["card_id"],
            "priority": 4,
            "created_at": row["updated_at"],
            "updated_at": row["updated_at"],
        }
        for row in card_importance
    ]
    for row in notes:
        row.pop("importance", None)
        for card in row.get("cards", []):
            card["priority"] = 4
    note_bytes = json.dumps(notes, separators=(",", ":")).encode()
    priority_bytes = json.dumps(priority_rows, separators=(",", ":")).encode()

    sections = [
        meta
        for meta in manifest["sections"]
        if meta["name"] not in ("card_importance", "importance_labels")
    ]
    for meta in sections:
        if meta["name"] == "notes":
            meta.update(
                path="sections/notes.json",
                part=1,
                parts=1,
                records=len(notes),
                bytes=len(note_bytes),
                sha256=hashlib.sha256(note_bytes).hexdigest(),
            )
    sections.append(
        {
            "name": "card_priorities",
            "part": 1,
            "parts": 1,
            "path": "sections/card_priorities.json",
            "records": len(priority_rows),
            "bytes": len(priority_bytes),
            "sha256": hashlib.sha256(priority_bytes).hexdigest(),
        }
    )
    manifest["format_version"] = 2
    manifest["sections"] = sections
    manifest["counts"] = {
        "notes": len(notes),
        "card_priorities": len(priority_rows),
    }

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as target:
        target.writestr("manifest.json", json.dumps(manifest))
        for entry in source.namelist():
            if entry == "manifest.json":
                continue
            if entry.startswith("sections/card_importance") or entry.startswith(
                "sections/importance_labels"
            ):
                continue
            if entry == "sections/notes.json":
                target.writestr(entry, note_bytes)
            else:
                target.writestr(entry, source.read(entry))
        target.writestr("sections/card_priorities.json", priority_bytes)
    source.close()
    buffer.seek(0)
    return buffer.read()


def test_fsz_v2_archive_resets_priorities(
    content: ContentService,
    user: object,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Legacy", "back": "Archive"},
            importance_tier=1,
        ),
    )
    # A card-level override is what the v2 archive carried in card_priorities.
    content.set_card_importance(
        user, note.cards[0].card.id, 2  # type: ignore[arg-type]
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    legacy = _downgrade_to_v2(data)
    target, target_user = _new_context(tmp_path, "fsz-v2.sqlite")
    try:
        _mode, report, counts = target.transfer_service.import_fsz(
            target_user,
            io.BytesIO(legacy),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert report.errors == ()
        assert report.importance_reset == len(note.cards)
        assert counts["importance_reset"] == len(note.cards)
        restored = target.content_service.list_notes(target_user).items[0]
        assert restored.note.importance == 3
        assert restored.cards[0].importance == 3
    finally:
        target.dispose()


def _fszc_container(
    record_guid: str,
    *,
    format_version: int,
    record_extra: dict[str, Any] | None = None,
) -> bytes:
    """A minimal UWorld container at the requested format version."""
    note_type = {
        "format": "fsrs-cards-note-type",
        "format_version": 1,
        "note_type": {
            "name": "Uworld Importance",
            "schema_version": 1,
            "fields": [
                {"name": "front", "required": True, "ordinal": 0},
                {"name": "choice_1", "required": True, "ordinal": 1},
                {"name": "choice_2", "required": True, "ordinal": 2},
                {"name": "correct", "required": True, "ordinal": 3},
                {"name": "question_id", "required": True, "ordinal": 4},
            ],
            "templates": [
                {
                    "key": "multiple_choice",
                    "name": "Multiple Choice",
                    "ordinal": 0,
                    "render": {
                        "kind": "multiple_choice",
                        "question": "{{front}}",
                        "answer": "{{choice_1}}",
                        "choice_fields": ["choice_1", "choice_2"],
                        "correct_field": "correct",
                    },
                }
            ],
        },
    }
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": format_version,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "record_count": 1,
        "media": [],
    }
    record = {
        "guid": record_guid,
        "fields": {
            "front": "Question",
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(b)",
            "question_id": "uw-1",
        },
        "tags": ["uworld::cardio"],
    }
    record.update(record_extra or {})
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("note_type.json", json.dumps(note_type))
        archive.writestr("records/0001.json", json.dumps(record))
    return buffer.getvalue()


def test_fszc_v2_records_reset_to_c(
    context,
    content: ContentService,
    user: object,
) -> None:
    deck = content.list_decks(user)[0]
    data = _fszc_container(
        "0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33",
        format_version=2,
        record_extra={"priority": 4},
    )
    report, counts, _key = import_container(
        io.BytesIO(data),
        content_service=content,
        media_service=context.media_service,
        user_id=user,  # type: ignore[arg-type]
        options=NoteImportOptions(
            note_type_key="",
            deck_id=deck.id,
            existing_notes="update",
            match_scope="notetype",
        ),
    )
    assert report.errors == ()
    assert report.importance_reset == 1
    assert counts["importance_reset"] == 1
    notes = content.list_notes(
        user, deck_id=deck.id, limit=10  # type: ignore[arg-type]
    ).items
    imported = next(
        note for note in notes if note.note.fields["front"] == "Question"
    )
    assert imported.note.importance == 3
    assert imported.cards[0].importance == 3


def test_fszc_v2_missing_priority_still_resets_to_c(
    context,
    content: ContentService,
    user: object,
) -> None:
    deck = content.list_decks(user)[0]
    data = _fszc_container(
        "1193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33",
        format_version=2,
    )
    report, counts, _key = import_container(
        io.BytesIO(data),
        content_service=content,
        media_service=context.media_service,
        user_id=user,  # type: ignore[arg-type]
        options=NoteImportOptions(
            note_type_key="",
            deck_id=deck.id,
            existing_notes="update",
            match_scope="notetype",
        ),
    )
    assert report.errors == ()
    assert report.importance_reset == 1
    assert counts["importance_reset"] == 1
    imported = next(
        note
        for note in content.list_notes(
            user, deck_id=deck.id, limit=10  # type: ignore[arg-type]
        ).items
        if note.note.fields["front"] == "Question"
    )
    assert imported.note.importance == 3
    assert imported.cards[0].importance == 3


def test_fszc_v3_missing_importance_stays_inherited(
    context,
    content: ContentService,
    user: object,
) -> None:
    deck = content.list_decks(user)[0]
    data = _fszc_container(
        "2193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33",
        format_version=3,
    )
    report, counts, _key = import_container(
        io.BytesIO(data),
        content_service=content,
        media_service=context.media_service,
        user_id=user,  # type: ignore[arg-type]
        options=NoteImportOptions(
            note_type_key="",
            deck_id=deck.id,
            existing_notes="update",
            match_scope="notetype",
        ),
    )
    assert report.errors == ()
    assert report.importance_reset == 0
    assert counts.get("importance_reset", 0) == 0
    imported = next(
        note
        for note in content.list_notes(
            user, deck_id=deck.id, limit=10  # type: ignore[arg-type]
        ).items
        if note.note.fields["front"] == "Question"
    )
    assert imported.note.importance is None
    assert imported.cards[0].importance == 3


def test_uworld_v3_handoff_note_exists() -> None:
    assert _ARCHIVE_REPO_PATH.is_file(), _ARCHIVE_REPO_PATH
    text = _ARCHIVE_REPO_PATH.read_text(encoding="utf-8")
    assert "format_version" in text and "3" in text
    assert "importance" in text
    assert "priority" in text
