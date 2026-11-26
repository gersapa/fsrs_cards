"""Bulk note-type edits keep per-note identity and card sets intact.

Field and template edits run per-note migrations over a whole type. The
batched path must produce the same fields, hashes, revisions, search
projection, and card sets that applying the edit note by note produces.
"""

from __future__ import annotations

from typing import Any

from fsrs_core.kernel.ids import UserId
from sqlalchemy import and_, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.mappers import fields_values
from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    note_search_fields,
    notes,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.hashing import note_content_hash
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteType,
    NoteTypeFieldEdit,
    NoteTypeTemplateEdit,
)
from fsrs_cards_api.modules.content.service import ContentService

NOTE_COUNT = 520
TAG = "bulk"


def _seed_basic_notes(
    content: ContentService,
    user: UserId,
    deck_id: Any,
    count: int = NOTE_COUNT,
) -> None:
    with content.unit_of_work() as uow:
        for index in range(count):
            content.create_note_in_uow(
                uow,
                user,
                CreateNoteCommand(
                    note_type_key="basic",
                    deck_id=deck_id,
                    fields={"front": f"Q{index}", "back": f"A{index}"},
                    tags=(TAG,),
                ),
            )
        uow.commit()


def _template_edits(note_type: NoteType) -> tuple[NoteTypeTemplateEdit, ...]:
    return tuple(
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
        for template in note_type.templates
    )


def _db_notes(
    context: AppContext,
    user: UserId,
    note_type_id: Any,
) -> tuple[list[Any], dict[Any, list[str]]]:
    with context.session_factory() as session:
        rows = session.execute(
            select(
                notes.c.note_id,
                notes.c.fields,
                notes.c.content_hash,
                notes.c.revision,
            )
            .where(
                notes.c.user_id == user,
                notes.c.note_type_id == note_type_id,
            )
            .order_by(notes.c.note_id)
        ).all()
        search_rows = session.execute(
            select(
                note_search_fields.c.note_id,
                note_search_fields.c.field_name,
            ).where(note_search_fields.c.user_id == user)
        ).all()
    search_names: dict[Any, list[str]] = {}
    for note_id, field_name in search_rows:
        search_names.setdefault(note_id, []).append(str(field_name))
    return list(rows), search_names


def _db_definitions(
    context: AppContext,
    user: UserId,
    note_type_id: Any,
) -> list[Any]:
    with context.session_factory() as session:
        return list(
            session.execute(
                select(
                    card_definitions.c.note_id,
                    card_definitions.c.fsrs_card_id,
                    card_definitions.c.template_id,
                    card_definitions.c.deleted_at,
                    card_definitions.c.deleted_reason,
                )
                .join(
                    notes,
                    and_(
                        notes.c.user_id == card_definitions.c.user_id,
                        notes.c.note_id == card_definitions.c.note_id,
                    ),
                )
                .where(
                    card_definitions.c.user_id == user,
                    notes.c.note_type_id == note_type_id,
                )
                .order_by(card_definitions.c.note_id)
            ).all()
        )


def test_bulk_field_edit_matches_per_note_identity(
    content: ContentService,
    context: AppContext,
    user: UserId,
) -> None:
    deck = content.list_decks(user)[0]
    _seed_basic_notes(content, user, deck.id)
    basic = content.get_note_type_by_key(user, "basic")
    assert basic is not None

    updated = content.update_note_type_fields(
        user,
        basic.id,
        fields=(
            NoteTypeFieldEdit(name="prompt", original_name="front"),
            NoteTypeFieldEdit(name="back", original_name="back"),
            NoteTypeFieldEdit(name="extra"),
        ),
        sort_field_index=0,
    )
    assert updated.key != "basic"

    rows, search_names = _db_notes(context, user, updated.id)
    assert len(rows) == NOTE_COUNT
    for row in rows:
        values = fields_values(row.fields)
        index = values["prompt"][1:]
        expected = {
            "prompt": f"Q{index}",
            "back": f"A{index}",
            "extra": "",
        }
        assert values == expected
        assert row.content_hash == note_content_hash(
            updated.key, expected, (TAG,)
        )
        # Created at revision 1; one content-hash change bumps it exactly once.
        assert row.revision == 2
        # The search projection follows the rename; empty fields are omitted.
        assert sorted(search_names[row.note_id]) == ["back", "prompt"]

    # A metadata-only edit rewrites no note: same hashes and revisions.
    hashes = {row.note_id: row.content_hash for row in rows}
    content.update_note_type_fields(
        user,
        updated.id,
        fields=(
            NoteTypeFieldEdit(
                name="prompt",
                original_name="prompt",
                description="Prompt",
            ),
            NoteTypeFieldEdit(name="back", original_name="back"),
            NoteTypeFieldEdit(name="extra", original_name="extra"),
        ),
        sort_field_index=1,
    )
    unchanged, _ = _db_notes(context, user, updated.id)
    assert len(unchanged) == NOTE_COUNT
    for row in unchanged:
        assert row.revision == 2
        assert row.content_hash == hashes[row.note_id]
    # Field edits never change the card set: one active card per note remains.
    definitions = _db_definitions(context, user, updated.id)
    assert len(definitions) == NOTE_COUNT
    assert all(row.deleted_at is None for row in definitions)


def test_bulk_template_edit_adds_and_removes_cards_for_every_note(
    content: ContentService,
    context: AppContext,
    user: UserId,
) -> None:
    deck = content.list_decks(user)[0]
    _seed_basic_notes(content, user, deck.id)
    basic = content.get_note_type_by_key(user, "basic")
    assert basic is not None
    initial = _db_definitions(context, user, basic.id)
    initial_cards = {row.note_id: row.fsrs_card_id for row in initial}
    assert len(initial_cards) == NOTE_COUNT
    assert all(row.deleted_at is None for row in initial)

    added = content.update_note_type_templates(
        user,
        basic.id,
        templates=(
            *_template_edits(basic),
            NoteTypeTemplateEdit(
                name="Reverse",
                question="{{back}}",
                answer="{{front}}",
            ),
        ),
    )
    forward_id, reverse_id = (template.id for template in added.templates)

    rows, _ = _db_notes(context, user, added.id)
    assert len(rows) == NOTE_COUNT
    for row in rows:
        expected = fields_values(row.fields)
        assert row.content_hash == note_content_hash(
            added.key, expected, (TAG,)
        )
        # Materializing the built-in changes the key, so every hash bumps once.
        assert row.revision == 2

    active = [row for row in _db_definitions(context, user, added.id) if row.deleted_at is None]
    by_note: dict[Any, list[Any]] = {}
    for row in active:
        by_note.setdefault(row.note_id, []).append(row)
    assert len(by_note) == NOTE_COUNT
    for note_id, definitions in by_note.items():
        assert {row.template_id for row in definitions} == {
            forward_id,
            reverse_id,
        }
        # The original card survives; the new card type adds exactly one card.
        assert {row.fsrs_card_id for row in definitions} >= {
            initial_cards[note_id]
        }
        assert len(definitions) == 2

    # Removing the added card type soft-deletes its cards and nothing else.
    content.update_note_type_templates(
        user,
        added.id,
        templates=_template_edits(added)[:1],
    )
    final = _db_definitions(context, user, added.id)
    final_active = [row for row in final if row.deleted_at is None]
    assert len(final_active) == NOTE_COUNT
    for row in final_active:
        assert row.fsrs_card_id == initial_cards[row.note_id]
        assert row.template_id == forward_id
    removed = [row for row in final if row.deleted_at is not None]
    assert len(removed) == NOTE_COUNT
    assert {row.template_id for row in removed} == {reverse_id}
    assert {row.deleted_reason for row in removed} == {"template"}

    # Soft deletion keeps the FSRS cards and leaves note identity untouched.
    hashes = {row.note_id: row.content_hash for row in rows}
    unchanged, _ = _db_notes(context, user, added.id)
    for row in unchanged:
        assert row.revision == 2
        assert row.content_hash == hashes[row.note_id]
    with context.session_factory() as session:
        stored = set(
            session.execute(
                select(cards.c.card_id).where(
                    cards.c.user_id == user,
                    cards.c.card_id.in_(
                        {row.fsrs_card_id for row in final}
                    ),
                )
            ).scalars()
        )
    assert stored == {row.fsrs_card_id for row in final}
