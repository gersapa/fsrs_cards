"""Deck/subdeck `.fszd` scoped archive export and import."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.schemas import DeckScope
from fsrs_cards_api.modules.import_export.service import TransferService
from tests.support import PNG_1X1, sqlite_url, upgrade


def _sections(data: bytes) -> dict[str, list[dict[str, object]]]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        return {
            name.removeprefix("sections/").removesuffix(".json"): json.loads(
                archive.read(name)
            )
            for name in archive.namelist()
            if name.startswith("sections/")
        }


def test_deck_archive_is_scoped_and_restores_the_tree(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id
    parent = content.create_deck(
        user, name="Archive Parent", preset_id=preset_id
    )
    child = content.create_deck(
        user,
        name="Child",
        preset_id=preset_id,
        parent_id=parent.id,
    )
    content.create_deck(
        user,
        name="Empty",
        preset_id=preset_id,
        parent_id=parent.id,
    )
    other = content.create_deck(
        user, name="Other Deck", preset_id=preset_id
    )
    media = context.media_service.upload(user, PNG_1X1, "pixel.png")
    parent_note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=parent.id,
            fields={
                "front": "Parent question",
                "back": f"Parent answer ![pixel](media:{media.media_id})",
            },
            tags=("parent",),
        ),
    )
    child_note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=child.id,
            fields={"front": "Child question", "back": "Child answer"},
            tags=("child",),
        ),
    )
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=other.id,
            fields={"front": "Other question", "back": "Other answer"},
        ),
    )

    bundle = transfer.export_fszd(
        user,
        scope=DeckScope(
            kind="deck",
            deck_id=parent.id,
            include_subdecks=True,
        ),
        mode="full",
        include_media=True,
    )
    data = bundle.fileobj.read()
    bundle.close()

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
    assert manifest["kind"] == "deck"
    assert manifest["scope"]["kind"] == "deck"
    sections = _sections(data)
    note_fronts = {
        note["fields"]["front"] for note in sections["notes"]
    }
    assert note_fronts == {"Parent question", "Child question"}
    deck_names = {deck["name"] for deck in sections["decks"]}
    assert {"Archive Parent", "Child", "Empty"} <= deck_names
    assert "Other Deck" not in deck_names
    assert f"media/{media.sha256}.png" in zipfile.ZipFile(
        io.BytesIO(data)
    ).namelist()

    url = sqlite_url(tmp_path / "fszd-restored.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        resolved, report, _counts = second.transfer_service.import_fszd(
            second_user,
            io.BytesIO(data),
            mode="auto",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert resolved == "restore"
        assert report.errors == ()
        restored = second.content_service.list_notes(
            second_user, limit=100
        ).items
        assert {note.note.guid for note in restored} == {
            parent_note.note.guid,
            child_note.note.guid,
        }
        paths = second.content_service.deck_paths(second_user)
        assert "Archive Parent::Child" in paths.values()
        assert "Archive Parent::Empty" in paths.values()
        assert "Other Deck" not in paths.values()
        assert any(
            metadata.media_id == media.media_id
            for metadata, _tags in second.media_service.list_archive_media(
                second_user
            )
        )
    finally:
        second.dispose()


def test_fresh_deck_archive_strips_history(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id
    deck = content.create_deck(
        user, name="Fresh Archive", preset_id=preset_id
    )
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Fresh Q", "back": "Fresh A"},
        ),
    )
    bundle = transfer.export_fszd(
        user,
        scope=DeckScope(
            kind="deck",
            deck_id=deck.id,
            include_subdecks=False,
        ),
        mode="fresh",
        include_media=False,
    )
    data = bundle.fileobj.read()
    bundle.close()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        names = set(archive.namelist())
        cards = json.loads(archive.read("sections/cards.json"))
    assert manifest["mode"] == "fresh"
    assert "sections/review_logs.json" not in names
    assert all(card["state"] == 0 for card in cards)
    assert all(card["stability"] is None for card in cards)
    assert all(card["difficulty"] is None for card in cards)
