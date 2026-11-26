"""Archive restore must never bind notes to another user's note type."""

from __future__ import annotations

import io
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from sqlalchemy import insert

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.content.models import note_types
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from tests.support import sqlite_url, upgrade


def test_restore_creates_an_owned_type_instead_of_reusing_a_foreign_key(
    tmp_path: Path,
) -> None:
    source_url = sqlite_url(tmp_path / "source.sqlite")
    upgrade(source_url)
    source = create_app_context(database_url=source_url, environment="test")
    try:
        source_user = source.local_profile_id()
        source.content_service.ensure_defaults(source_user)
        deck = source.content_service.list_decks(source_user)[0]
        custom = source.content_service.create_note_type(
            source_user, "Shared type", "basic"
        )
        source.content_service.create_note(
            source_user,
            CreateNoteCommand(
                note_type_key=custom.key,
                deck_id=deck.id,
                fields={"front": "Question", "back": "Answer"},
            ),
        )
        bundle = source.transfer_service.export_fsz(
            source_user, mode="full", include_media=False
        )
        data = bundle.fileobj.read()
        bundle.close()
    finally:
        source.dispose()

    target_url = sqlite_url(tmp_path / "target.sqlite")
    upgrade(target_url)
    target = create_app_context(database_url=target_url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        now = datetime.now(UTC)
        other_user = uuid4()
        other_type = uuid4()
        with target.session_factory() as session:
            session.execute(
                insert(users).values(
                    user_id=other_user,
                    display_name="Other user",
                    is_local=False,
                    created_at=now,
                    updated_at=now,
                )
            )
            session.execute(
                insert(note_types).values(
                    note_type_id=other_type,
                    user_id=other_user,
                    key=custom.key,
                    name="Other user's type",
                    schema_version=1,
                    latex_svg=False,
                    sort_field_ordinal=0,
                    allows_multiple_correct=False,
                    quick_add=False,
                    created_at=now,
                    updated_at=now,
                )
            )
            session.commit()

        resolved, report, _counts = target.transfer_service.import_fsz(
            target_user,
            io.BytesIO(data),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )

        assert resolved == "restore"
        assert report.errors == ()
        notes = target.content_service.list_notes(
            target_user, limit=10
        ).items
        assert len(notes) == 1
        restored = notes[0].note
        assert restored.note_type_id != other_type
        assert restored.note_type_key != custom.key
        owned_keys = {
            note_type.key
            for note_type in target.content_service.list_note_types(
                target_user
            )
        }
        assert restored.note_type_key in owned_keys
    finally:
        target.dispose()
