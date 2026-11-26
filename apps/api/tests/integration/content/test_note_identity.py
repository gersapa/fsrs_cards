"""Stable note identity, content hashes, and revisions."""

from __future__ import annotations

from fsrs_cards_api.modules.content.hashing import note_content_hash
from fsrs_cards_api.modules.content.identifiers import is_uuid7
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteTypeFieldEdit,
    NoteTypeTemplateEdit,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService


def test_note_guid_hash_and_revision(content: ContentService, user: object) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q", "back": "A"},
            tags=("T",),
        ),
    )
    assert is_uuid7(note.note.guid)
    assert note.note.revision == 1
    assert note.note.content_hash == note_content_hash(
        "basic", note.note.fields, note.tags
    )

    changed = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(fields={"front": "Q", "back": "A2"}),
    )
    assert changed.note.revision == 2
    assert changed.note.content_hash != note.note.content_hash

    unchanged = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(fields={"front": "Q", "back": "A2"}),
    )
    assert unchanged.note.revision == 2

    preset_id = deck.preset_id
    other_deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Identity move",
        preset_id=preset_id,
    )
    moved = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(deck_id=other_deck.id),
    )
    assert moved.note.revision == 2

    prioritized = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(importance_tier=1, change_importance=True),
    )
    assert prioritized.note.revision == 2

    with_retention = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(retention_override=0.9, change_retention=True),
    )
    assert with_retention.note.revision == 2

    retagged = content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(tags=("T", "new")),
    )
    assert retagged.note.revision == 3


def test_template_edit_materialization_rehashes_notes(
    content: ContentService,
    user: object,
) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q", "back": "A"},
        ),
    )
    basic = content.get_note_type_by_key(user, "basic")  # type: ignore[arg-type]
    updated = content.update_note_type_templates(
        user,  # type: ignore[arg-type]
        basic.id,
        templates=tuple(
            NoteTypeTemplateEdit(
                name=template.name,
                original_key=template.key,
                question=str(template.render.get("question", "")),
                answer=str(template.render.get("answer", "")),
                requires_field=(
                    template.render.get("requires_field")
                    if isinstance(template.render.get("requires_field"), str)
                    else None
                ),
                answer_mode=(
                    template.render.get("answer_mode")
                    if isinstance(template.render.get("answer_mode"), str)
                    else None
                ),
                css=(
                    template.render.get("css")
                    if isinstance(template.render.get("css"), str)
                    else None
                ),
            )
            for template in basic.templates
        ),
    )

    refreshed = content.get_note(user, note.note.id)  # type: ignore[arg-type]
    assert updated.key != "basic"
    assert refreshed.note.note_type_key == updated.key
    assert refreshed.note.revision == 2
    assert refreshed.note.content_hash != note.note.content_hash


def test_field_edit_materialization_rehashes_notes(
    content: ContentService,
    user: object,
) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q", "back": "A"},
        ),
    )
    basic = content.get_note_type_by_key(user, "basic")  # type: ignore[arg-type]
    updated_type = content.update_note_type_fields(
        user,  # type: ignore[arg-type]
        basic.id,
        fields=(
            NoteTypeFieldEdit(name="prompt", original_name="front"),
            NoteTypeFieldEdit(name="back", original_name="back"),
        ),
        sort_field_index=0,
    )
    assert updated_type.key != "basic"
    refreshed = content.get_note(user, note.note.id)  # type: ignore[arg-type]
    assert refreshed.note.note_type_key == updated_type.key
    assert refreshed.note.fields == {"prompt": "Q", "back": "A"}
    assert refreshed.note.revision == 2
    assert refreshed.note.content_hash != note.note.content_hash
