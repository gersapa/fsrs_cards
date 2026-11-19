"""Split a deck `.fszd` into independent parts and import every part."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.schemas import DeckScope
from fsrs_cards_api.modules.import_export.service import TransferService
from tests.support import (
    PNG_1X1,
    load_fszd_splitter,
    sqlite_url,
    upgrade,
)

split = load_fszd_splitter()


def test_split_parts_are_complete_and_restore_as_a_set(
    context,
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id
    parent = content.create_deck(user, name="Split Parent", preset_id=preset_id)
    child = content.create_deck(
        user,
        name="Split Child",
        preset_id=preset_id,
        parent_id=parent.id,
    )
    media = context.media_service.upload(user, PNG_1X1, "shared.png")
    notes = [
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=parent.id,
                fields={
                    "front": f"Split question {index}",
                    "back": (f"Answer {index} ![pixel](media:{media.media_id}) " + "x" * 80_000),
                },
                tags=("split",),
            ),
        )
        for index in range(3)
    ]
    child_note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=child.id,
            fields={"front": "Child question", "back": "Child answer"},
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
    source = tmp_path / "split.fszd"
    source.write_bytes(bundle.fileobj.read())
    bundle.close()

    result = split.split(
        source,
        part_size=256 * 1024,
        output_dir=tmp_path / "set",
        force=True,
    )
    assert len(result.parts) >= 2
    parts = sorted(result.output.glob("*.part*.fszd"))
    with zipfile.ZipFile(parts[0]) as archive:
        first_manifest = json.loads(archive.read("manifest.json"))
    set_block = first_manifest["set"]
    assert set_block["format"] == "fsrs-cards-split-set"
    assert set_block["part"] == 1
    assert set_block["part_count"] == len(result.parts)
    assert [part["name"] for part in set_block["parts"]] == [
        part.name for part in parts
    ]
    assert sum(part["notes"] for part in set_block["parts"]) == 4
    assert not list(result.output.glob("*.json"))

    url = sqlite_url(tmp_path / "fszd-set-restored.sqlite")
    upgrade(url)
    second = create_app_context(database_url=url, environment="test")
    try:
        second_user = second.local_profile_id()
        second.content_service.ensure_defaults(second_user)
        with parts[0].open("rb") as handle:
            begun = second.transfer_service.begin_set_import(
                second_user, handle, parts[0].name
            )
        for part in parts[1:]:
            with part.open("rb") as handle:
                second.transfer_service.add_set_part(
                    second_user, begun.set_id, handle, part.name
                )
        set_format, report, _counts = (
            second.transfer_service.commit_set_import(
                second_user,
                begun.set_id,
                options=json.dumps(
                    {
                        "mode": "auto",
                        "existing_notes": "update",
                        "match_scope": "notetype",
                        "tag_all": [],
                        "tag_updated": [],
                    }
                ),
            )
        )
        assert set_format == "fszd"
        assert report.errors == ()
        restored = second.content_service.list_notes(second_user, limit=100).items
        assert {note.note.guid for note in restored} == {
            *(note.note.guid for note in notes),
            child_note.note.guid,
        }
        paths = second.content_service.deck_paths(second_user)
        assert "Split Parent::Split Child" in paths.values()
        assert any(
            metadata.media_id == media.media_id
            for metadata, _tags in second.media_service.list_archive_media(second_user)
        )
    finally:
        second.dispose()


def test_fresh_archive_splits_without_history_sections(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id
    deck = content.create_deck(user, name="Fresh Split", preset_id=preset_id)
    for index in range(2):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=deck.id,
                fields={
                    "front": f"Fresh split {index}",
                    "back": "y" * 80_000,
                },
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
    source = tmp_path / "fresh.fszd"
    source.write_bytes(bundle.fileobj.read())
    bundle.close()
    result = split.split(
        source,
        part_size=256 * 1024,
        output_dir=tmp_path / "fresh-set",
        force=True,
    )
    assert result.parts
    for part in result.parts:
        with zipfile.ZipFile(part.path) as archive:
            manifest = json.loads(archive.read("manifest.json"))
            assert manifest["mode"] == "fresh"
            assert "sections/review_logs.json" not in archive.namelist()
            cards = json.loads(archive.read("sections/cards.json"))
        assert all(card["state"] == 0 for card in cards)
