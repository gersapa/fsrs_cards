"""Full collection `.fsz` export and import."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.service import TransferService
from tests.support import PNG_1X1, sqlite_url, upgrade


def test_full_round_trip_preserves_note_and_media(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={
                "front": "Question",
                "back": f"Answer ![pixel](media:{media.media_id})",
            },
            tags=("archive",),
        ),
    )

    bundle = transfer.export_fsz(user, mode="full", include_media=True)
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = set(archive.namelist())
        assert "manifest.json" in names
        assert "sections/notes.json" in names
        assert f"media/{media.sha256}.png" in names

    url = sqlite_url(tmp_path / "restored.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        resolved, report, counts = second.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert resolved == "restore"
        assert report.errors == ()
        assert counts["notes"] >= 1
        notes = second.content_service.list_notes(
            second_user, deck_id=deck.id, limit=100
        ).items
        assert len(notes) == 1
        restored = notes[0].note
        assert restored.id == note.note.id
        assert restored.guid == note.note.guid
        assert restored.fields["front"] == "Question"
        assert f"media:{media.media_id}" in restored.fields["back"]
        assert notes[0].tags == ("archive",)
        media_rows = second.media_service.list_archive_media(second_user)
        assert any(
            metadata.media_id == media.media_id
            for metadata, _tags in media_rows
        )
    finally:
        second.dispose()


def test_export_never_writes_identity_or_tokens(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
) -> None:
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,
            fields={"front": "Q", "back": "A"},
        ),
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert "sections/users.json" not in archive.namelist()
        assert "sections/api_tokens.json" not in archive.namelist()
        assert "sections/backup_settings.json" not in archive.namelist()

def test_fresh_export_strips_history_and_resets_state(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    context.media_service.update_media(
        user,
        media.media_id,
        description="A single pixel",
        description_set=True,
        tags=("diagram",),
    )
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q", "back": f"![p](media:{media.media_id})"},
            tags=("fresh",),
        ),
    )
    bundle = transfer.export_fsz(user, mode="fresh", include_media=True)
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = set(archive.namelist())
        assert "sections/notes.json" in names
        assert "sections/review_logs.json" not in names
        assert "sections/card_flags.json" not in names
        assert "sections/importance_labels.json" not in names
        assert "sections/card_importance.json" not in names

    url = sqlite_url(tmp_path / "fresh.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        resolved, _report, _counts = second.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert resolved == "restore"
        notes = second.content_service.list_notes(
            second_user, deck_id=deck.id, limit=100
        ).items
        assert len(notes) == 1
        assert notes[0].cards[0].card.state == 0
        assert notes[0].cards[0].card.stability is None
        settings = second.content_service.get_settings(second_user)
        assert settings.timezone == "UTC"
        rows = {
            metadata.media_id: (metadata, tags)
            for metadata, tags in second.media_service.list_archive_media(
                second_user
            )
        }
        restored = next(iter(rows.values()))
        assert restored[0].description == "A single pixel"
        assert restored[1] == ("diagram",)
    finally:
        second.dispose()


def test_merge_adds_content_with_fresh_cards(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Imported", "back": "Answer"},
        ),
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    url = sqlite_url(tmp_path / "merge.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        second_deck = second.content_service.list_decks(second_user)[0]
        second.content_service.create_note(
            second_user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=second_deck.id,
                fields={"front": "Existing", "back": "Local"},
            ),
        )
        resolved, report, counts = second.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert resolved == "merge"
        assert report.errors == ()
        assert counts["notes"] == 1
        notes = second.content_service.list_notes(
            second_user, limit=100
        ).items
        assert {note.note.fields["front"] for note in notes} == {
            "Existing",
            "Imported",
        }
        imported = next(
            note for note in notes if note.note.fields["front"] == "Imported"
        )
        assert imported.cards[0].card.state == 0
    finally:
        second.dispose()


def test_excluding_media_leaves_references_without_bytes(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q", "back": f"![p](media:{media.media_id})"},
        ),
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["media"]["included"] is False
        assert all(entry["path"] is None for entry in manifest["media_files"])
        assert not any(name.startswith("media/") for name in archive.namelist())


def test_http_routes_stream_and_inspect(client, content, user) -> None:
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,
            fields={"front": "HTTP", "back": "route"},
        ),
    )
    exported = client.post(
        "/v1/export/fsz",
        json={"mode": "full", "include_media": False, "progress_id": None},
    )
    assert exported.status_code == 200
    assert exported.headers["content-type"] == "application/zip"
    assert "attachment" in exported.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(exported.content)) as archive:
        assert "manifest.json" in archive.namelist()

    inspected = client.post(
        "/v1/import/fsz/inspect",
        files={"file": ("collection.fsz", exported.content, "application/zip")},
    )
    assert inspected.status_code == 200
    body = inspected.json()
    assert body["format"] == "fsz"
    assert body["counts"]["notes"] >= 1
    assert body["can_restore"] is False


def test_merge_accepts_stored_field_based_choices(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = content.list_decks(user)[0]
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=deck.id,
            fields={
                "front": "Pick one",
                "choice_1": "Alpha",
                "choice_2": "Beta",
                "choice_3": "Gamma",
                "correct": "b",
            },
        ),
    )
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    url = sqlite_url(tmp_path / "mc-merge.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        resolved, report, counts = second.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert resolved == "merge"
        assert report.errors == ()
        assert counts["notes"] == 1
        notes = second.content_service.list_notes(
            second_user, limit=100
        ).items
        assert len(notes) == 1
        assert notes[0].note.fields["choice_1"] == "Alpha"
        assert notes[0].note.fields["correct"] == "b"
        assert len(notes[0].cards) == 1
    finally:
        second.dispose()


def test_restore_keeps_soft_deleted_decks_deleted(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    active_deck = content.list_decks(user)[0]
    temporary = content.create_deck(
        user, name="Temporary", preset_id=active_deck.preset_id
    )
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=active_deck.id,
            fields={"front": "Q", "back": "A"},
        ),
    )
    content.delete_deck(user, temporary.id)
    bundle = transfer.export_fsz(user, mode="full", include_media=False)
    data = bundle.fileobj.read()
    bundle.close()

    url = sqlite_url(tmp_path / "decks.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        second.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        restored_ids = {
            deck.id for deck in second.content_service.list_decks(second_user)
        }
        assert active_deck.id in restored_ids
        assert temporary.id not in restored_ids
    finally:
        second.dispose()
