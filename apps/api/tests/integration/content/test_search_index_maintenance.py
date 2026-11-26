"""The derived search projection must follow every mutation."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import inspect, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.content.mappers import fields_values
from fsrs_cards_api.infrastructure.content.models import (
    browser_cards,
    decks,
    note_search_fields,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    tags,
)
from fsrs_cards_api.modules.content.search_projection import (
    DELIMITER,
    FieldSpec,
    project_note,
    project_tags,
)


def _stored_projection(session: Any, note_id: UUID) -> tuple[Any, tuple[Any, ...]]:
    row = session.execute(
        select(
            notes.c.note_type_id,
            notes.c.fields,
            notes.c.search_text_raw,
            notes.c.search_text_fold,
            notes.c.has_searchable_fields,
            notes.c.sort_text,
            notes.c.answer_text,
            notes.c.tags_text,
        ).where(notes.c.note_id == note_id)
    ).one()
    sort_ordinal = session.execute(
        select(note_types.c.sort_field_ordinal).where(
            note_types.c.note_type_id == row.note_type_id
        )
    ).scalar_one()
    specs = tuple(
        FieldSpec(
            name=str(spec.name),
            ordinal=int(spec.ordinal),
            exclude_from_search=bool(spec.exclude_from_search),
        )
        for spec in session.execute(
            select(
                note_type_fields.c.ordinal,
                note_type_fields.c.name,
                note_type_fields.c.exclude_from_search,
            )
            .where(note_type_fields.c.note_type_id == row.note_type_id)
            .order_by(note_type_fields.c.ordinal)
        )
    )
    projection = project_note(fields_values(row.fields), specs, sort_ordinal)
    assert row.search_text_raw == projection.search_text_raw
    assert row.search_text_fold == projection.search_text_fold
    assert row.has_searchable_fields is projection.has_searchable_fields
    assert row.sort_text == projection.sort_text
    assert row.answer_text == projection.answer_text
    names = session.execute(
        select(tags.c.name)
        .join(note_tags, note_tags.c.tag_id == tags.c.tag_id)
        .where(note_tags.c.note_id == note_id)
    ).scalars()
    assert row.tags_text == project_tags([str(name) for name in names])
    stored_fields = tuple(
        (
            int(field.ordinal),
            str(field.field_name),
            str(field.field_name_fold),
            str(field.field_text),
            str(field.field_fold),
            bool(field.searchable),
        )
        for field in session.execute(
            select(note_search_fields)
            .where(note_search_fields.c.note_id == note_id)
            .order_by(note_search_fields.c.ordinal)
        ).mappings()
    )
    expected_fields = tuple(
        (
            field.ordinal,
            field.field_name,
            field.field_name_fold,
            field.field_text,
            field.field_fold,
            field.searchable,
        )
        for field in projection.fields
    )
    return row, stored_fields, expected_fields


def _browser_rows(session: Any, note_id: UUID) -> list[dict[str, Any]]:
    # The Table object also declares legacy compatibility columns that are not
    # part of the migrated head schema; select only the live columns.
    columns = [
        browser_cards.c[column["name"]]
        for column in inspect(session.connection()).get_columns("browser_cards")
    ]
    return [
        dict(row._mapping)
        for row in session.execute(
            select(*columns)
            .where(browser_cards.c.note_id == note_id)
            .order_by(browser_cards.c.card_id)
        )
    ]


def _check(context: AppContext, note_id: UUID) -> None:
    with context.session_factory() as session:
        row, stored, expected = _stored_projection(session, note_id)
        assert stored == expected
        assert row is not None
        before = _browser_rows(session, note_id)
    with context.session_factory() as session:
        SqlBrowserIndexRepository(session).rebuild_user(
            context.local_profile_id()
        )
        session.commit()
    with context.session_factory() as session:
        after = _browser_rows(session, note_id)
    assert before, "the note should have a browser row"
    assert before == after


def test_projection_follows_note_tag_deck_and_field_type_changes(
    client: TestClient,
    context: AppContext,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Alpha Straße", "back": "Beta"},
            "tags": ["Geo", "geo::Europe"],
        },
    )
    assert created.status_code == 201, created.text
    note_id = UUID(created.json()["note_id"])
    _check(context, note_id)

    updated = client.patch(
        f"/v1/notes/{note_id}",
        json={
            "fields": {"front": "Alpha changed", "back": "Beta changed"},
            "tags": ["geo"],
        },
    )
    assert updated.status_code == 200, updated.text
    _check(context, note_id)

    marked = client.put(f"/v1/notes/{note_id}/marked", json={"marked": True})
    assert marked.status_code == 200, marked.text
    _check(context, note_id)

    child = client.post(
        "/v1/decks",
        json={
            "name": "Child",
            "preset_id": client.get("/v1/presets").json()[0]["preset_id"],
            "parent_id": deck["deck_id"],
        },
    )
    assert child.status_code == 201, child.text
    child_id = child.json()["deck_id"]
    moved = client.patch(
        f"/v1/notes/{note_id}",
        json={"deck_id": child_id},
    )
    assert moved.status_code == 200, moved.text
    with context.session_factory() as session:
        paths = {
            row.deck_id: (row.path_text, row.path_fold)
            for row in session.execute(select(decks))
        }
    assert paths[UUID(child_id)] == (
        f"{deck['name']}::Child",
        f"{deck['name']}::Child".casefold(),
    )
    assert paths[UUID(deck["deck_id"])][0] == deck["name"]

    note_types_out = client.get("/v1/note-types").json()
    basic = next(
        item for item in note_types_out if item["key"] == "basic"
    )
    edited = client.put(
        f"/v1/note-types/{basic['note_type_id']}/fields",
        json={
            "fields": [
                {
                    "name": "front",
                    "original_name": "front",
                    "exclude_from_search": False,
                },
                {
                    "name": "back",
                    "original_name": "back",
                    "exclude_from_search": True,
                },
            ],
            "sort_field_index": 1,
        },
    )
    assert edited.status_code == 200, edited.text
    _check(context, note_id)
    with context.session_factory() as session:
        row = session.execute(
            select(notes.c.search_text_raw, notes.c.sort_text, notes.c.answer_text)
            .where(notes.c.note_id == note_id)
        ).one()
    assert row.search_text_raw == f"{DELIMITER}Alpha changed{DELIMITER}"
    assert "beta changed" not in row.search_text_raw.casefold()
    assert row.sort_text == "beta changed"
    assert row.answer_text == "alpha changed"

    # Repair is idempotent and does not change the stored projection.
    context.content_service.rebuild_search_index(context.local_profile_id())
    _check(context, note_id)
