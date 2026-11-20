"""Archive import/export options: progress, update conditions, and presets."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from tests.support import sqlite_url, upgrade


def _deck(content: ContentService, user, name: str = "Archive"):
    preset_id = content.list_decks(user)[0].preset_id
    return content.create_deck(user, name=name, preset_id=preset_id)


def _note(content: ContentService, user, deck_id, front: str = "Question"):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
        ),
    )


def _export(transfer: TransferService, user, **kwargs) -> bytes:
    bundle = transfer.export_fsz(user, mode=kwargs.pop("mode", "full"), **kwargs)
    try:
        return bundle.fileobj.read()
    finally:
        bundle.close()


def _second_library(tmp_path: Path, name: str):
    url = sqlite_url(tmp_path / f"{name}.sqlite")
    upgrade(url)
    context = create_app_context(database_url=url, environment="test")
    user = context.local_profile_id()
    context.content_service.ensure_defaults(user)
    return context, user


def _restore(context, user, data: bytes, **kwargs):
    return context.transfer_service.import_fsz(
        user,
        io.BytesIO(data),
        mode="restore",
        existing_notes="update",
        match_scope="notetype",
        tag_all=(),
        tag_updated=(),
        **kwargs,
    )


def test_restore_without_learning_progress_starts_fresh(
    content: ContentService,
    user,
    transfer: TransferService,
    sessions,
    reviews,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user)
    note = _note(content, user, deck.id)
    state = sessions.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(randomization_mode="off"),
            seed=5,
        ),
    )
    item = state.next_item
    assert item is not None
    reviews.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )
    source_view = content.get_note(user, note.note.id)
    assert source_view.cards[0].card.reps > 0

    data = _export(transfer, user, include_media=True)
    context, second_user = _second_library(tmp_path, "fresh")
    try:
        _resolved, report, _counts = _restore(
            context,
            second_user,
            data,
            include_learning_progress=False,
        )
        restored = context.content_service.get_note(second_user, note.note.id)
        card = restored.cards[0].card
        assert card.reps == 0
        assert card.lapses == 0
        assert int(card.state) == 0
        assert any(
            "Learning progress was not restored" in issue.message
            for issue in report.warnings
        )
    finally:
        context.dispose()


def test_merge_update_conditions(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user)
    note = _note(content, user, deck.id, front="Original")
    data = _export(transfer, user, include_media=False)

    context, second_user = _second_library(tmp_path, "merge")
    try:
        _restore(context, second_user, data)
        target_id = note.note.id
        context.content_service.update_note(
            second_user,
            target_id,
            UpdateNoteCommand(fields={"front": "Changed", "back": "Answer"}),
        )

        _mode, never, _counts = context.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
            notes_update="never",
        )
        assert never.updated == 0
        assert never.ignored >= 1
        assert (
            context.content_service.get_note(second_user, target_id)
            .note.fields["front"]
            == "Changed"
        )

        _mode, always, _counts = context.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
            notes_update="always",
        )
        assert always.updated == 1
        assert (
            context.content_service.get_note(second_user, target_id)
            .note.fields["front"]
            == "Original"
        )

        context.content_service.update_note(
            second_user,
            target_id,
            UpdateNoteCommand(fields={"front": "Changed again", "back": "Answer"}),
        )
        _mode, newer, _counts = context.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
            notes_update="newer",
        )
        assert newer.updated == 0
        assert (
            context.content_service.get_note(second_user, target_id)
            .note.fields["front"]
            == "Changed again"
        )
    finally:
        context.dispose()


def test_export_without_presets_remaps_to_the_target_default(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user)
    _note(content, user, deck.id)
    data = _export(transfer, user, include_media=False, include_presets=False)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = set(archive.namelist())
    assert "sections/presets.json" not in names
    assert "sections/preset_options.json" not in names

    context, second_user = _second_library(tmp_path, "presets")
    try:
        _resolved, report, _counts = _restore(context, second_user, data)
        expected = context.content_service.default_preset_id(second_user)
        for restored_deck in context.content_service.list_decks(second_user):
            assert restored_deck.preset_id == expected
        assert any(
            "default preset" in issue.message for issue in report.warnings
        )
    finally:
        context.dispose()


def test_merge_reuses_a_same_path_deck(
    content: ContentService,
    user,
    transfer: TransferService,
    tmp_path: Path,
) -> None:
    deck = _deck(content, user, "Merge Deck")
    _note(content, user, deck.id)
    data = _export(transfer, user, include_media=False)

    context, second_user = _second_library(tmp_path, "decks")
    try:
        _restore(context, second_user, data)
        _mode, report, _counts = context.transfer_service.import_fsz(
            second_user,
            io.BytesIO(data),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
            notes_update="always",
        )
        assert report.errors == ()
        paths = context.content_service.deck_paths(second_user)
        assert list(paths.values()).count("Merge Deck") == 1
        notes = context.content_service.list_notes(
            second_user,
            deck_id=next(
                deck_id
                for deck_id, path in paths.items()
                if path == "Merge Deck"
            ),
            limit=100,
        ).items
        assert len(notes) == 1
    finally:
        context.dispose()
