"""UWorld `.fszc` v2 export."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import pytest

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteTypeFieldEdit,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.errors import ExportScopeError
from fsrs_cards_api.modules.import_export.schemas import (
    CollectionScope,
    FszcImportOptionsSchema,
    NotesScope,
)
from fsrs_cards_api.modules.import_export.service import TransferService
from tests.support import PNG_1X1, sqlite_url, upgrade


def _qbank_type(content: ContentService, user) -> str:
    note_type = content.create_note_type(user, "Uworld Export", "multiple_choice")
    edits = [
        NoteTypeFieldEdit(
            name=field.name,
            original_name=field.name,
            collapsed=field.collapsed,
            exclude_from_search=field.exclude_from_search,
        )
        for field in note_type.fields
    ]
    edits.append(NoteTypeFieldEdit(name="question_id"))
    updated = content.update_note_type_fields(
        user,
        note_type.id,
        fields=edits,
        sort_field_index=0,
    )
    return updated.key


def _note(
    content: ContentService,
    user,
    deck_id,
    key: str,
    front: str = "Question",
):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key=key,
            deck_id=deck_id,
            fields={
                "front": front,
                "choice_1": "a) one",
                "choice_2": "b) two",
                "correct": "(b)",
                "explanation": "because",
                "question_id": "1556",
            },
            tags=("uworld::step1",),
        ),
    )


def test_export_writes_a_v3_container_and_round_trips(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    note = _note(content, user, deck.id, key, front="Stem question")

    bundle = transfer.export_fszc(
        user,
        scope=CollectionScope(kind="collection"),
        qbank_id="uworld_step1",
        year="2026",
        deck_path=None,
        include_media=True,
    )
    assert bundle.filename.startswith("uworld_step1_2026_")
    assert bundle.filename.endswith(".fszc")
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = set(archive.namelist())
        manifest = json.loads(archive.read("manifest.json"))
        record = json.loads(archive.read("records/0001.json"))
        assert "note_type.json" in names
        assert manifest["format_version"] == 3
        assert "priority" not in record
        assert manifest["qbank_id"] == "uworld_step1"
        assert manifest["year"] == "2026"
        assert record["guid"] == note.note.guid
        assert record["fields"]["question_id"] == "1556"
        assert set(record["tags"]) >= {"uworld::step1", "qbank::uworld_step1", "year::2026"}

    url = sqlite_url(tmp_path / "imported.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        deck_id = second.content_service.list_decks(second_user)[0].id
        report, counts = second.transfer_service.import_fszc(
            second_user,
            io.BytesIO(data),
            options=FszcImportOptionsSchema(
                deck_id=deck_id,
                existing_notes="update",
                match_scope="notetype",
            ),
        )
        assert report.errors == ()
        assert counts["records"] == 1
        notes = second.content_service.list_notes(
            second_user, deck_id=deck_id, limit=10
        ).items
        assert len(notes) == 1
        assert notes[0].note.guid == note.note.guid
        assert notes[0].note.fields["question_id"] == "1556"
        assert set(notes[0].tags) >= {"qbank::uworld_step1", "year::2026"}
    finally:
        second.dispose()


def test_export_packages_referenced_media(
    content: ContentService,
    user,
    transfer: TransferService,
    context,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    _note(
        content,
        user,
        deck.id,
        key,
        front=f"Stem ![pixel](media:{media.media_id})",
    )
    bundle = transfer.export_fszc(
        user,
        scope=CollectionScope(kind="collection"),
        qbank_id="uworld_step1",
        year="2026",
        deck_path="UWorld::2026",
        include_media=True,
    )
    data = bundle.fileobj.read()
    bundle.close()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = set(archive.namelist())
        manifest = json.loads(archive.read("manifest.json"))
        record = json.loads(archive.read("records/0001.json"))
        assert manifest["deck_path"] == "UWorld::2026"
        assert manifest["media"]
        asset = manifest["media"][0]["path"]
        assert asset in names
        assert f"asset:{asset}" in record["fields"]["front"]
        assert "media:" not in record["fields"]["front"]


def test_export_requires_one_multiple_choice_type(
    content: ContentService,
    user,
    transfer: TransferService,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    _note(content, user, deck.id, key)
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Basic", "back": "Answer"},
        ),
    )
    with pytest.raises(ExportScopeError):
        transfer.export_fszc(
            user,
            scope=CollectionScope(kind="collection"),
            qbank_id="uworld_step1",
            year="2026",
            deck_path=None,
            include_media=False,
        )


def test_export_requires_a_non_empty_question_id(
    content: ContentService,
    user,
    transfer: TransferService,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    created = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key=key,
            deck_id=deck.id,
            fields={
                "front": "No id",
                "choice_1": "a) one",
                "choice_2": "b) two",
                "correct": "(b)",
                "question_id": "",
            },
        ),
    )
    with pytest.raises(ExportScopeError) as exc:
        transfer.export_fszc(
            user,
            scope=CollectionScope(kind="collection"),
            qbank_id="uworld_step1",
            year="2026",
            deck_path=None,
            include_media=False,
        )
    message = str(exc.value)
    assert "question_id" in message
    assert created.note.guid in message
    assert "No id" in message


def test_export_summary_reports_records_type_and_media(
    content: ContentService,
    user,
    transfer: TransferService,
    context,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    note = _note(
        content,
        user,
        deck.id,
        key,
        front=f"Stem ![pixel](media:{media.media_id})",
    )
    summary = transfer.export_fszc_summary(
        user,
        scope=NotesScope(kind="notes", note_ids=[note.note.id]),
    )
    assert summary == {
        "records": 1,
        "note_type": "Uworld Export",
        "media_count": 1,
    }


def test_export_reports_stage_and_record_progress(
    content: ContentService,
    user,
    transfer: TransferService,
) -> None:
    key = _qbank_type(content, user)
    deck = content.list_decks(user)[0]
    _note(content, user, deck.id, key)
    progress_id = "33333333-2222-4333-8444-555555555555"

    bundle = transfer.export_fszc(
        user,
        scope=CollectionScope(kind="collection"),
        qbank_id="uworld_step1",
        year="2026",
        deck_path=None,
        include_media=True,
        progress_id=progress_id,
    )
    bundle.close()

    snapshot = transfer.fsz_progress(user, progress_id)
    assert snapshot.phase == "done"
    assert snapshot.stage == "writing"
    assert snapshot.stage_index == 3
    assert snapshot.stage_count == 3
    assert snapshot.overall_processed == 1
    assert snapshot.overall_unit == "records"
