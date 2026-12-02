"""In-collection duplicate search by note type and field."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import CreateNoteCommand, NoteView
from fsrs_cards_api.modules.content.service import ContentService


def _basic_type_id(content: ContentService, user: UserId) -> str:
    return str(content.get_note_type_by_key(user, "basic").id)


def _create(
    content: ContentService,
    user: UserId,
    *,
    front: str,
    back: str = "A",
) -> NoteView:
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,
            fields={"front": front, "back": back},
            tags=(),
        ),
    )


def _scan(
    client: TestClient,
    note_type_id: str,
    *,
    field: str = "front",
    limit: int = 50,
    member_limit: int = 10,
):
    return client.get(
        "/v1/browser/duplicates",
        params={
            "note_type_id": note_type_id,
            "field": field,
            "limit": limit,
            "member_limit": member_limit,
        },
    )


def test_groups_duplicates_and_ignores_unique_notes(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    first = _create(content, user, front=" Capital of France? ")
    second = _create(content, user, front="capital of FRANCE?")
    _create(content, user, front="Capital of Italy?")

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["scanned"] == 3
    assert body["group_count"] == 1
    assert body["duplicate_note_count"] == 1
    assert body["truncated"] is False
    group = body["groups"][0]
    assert group["value"] == "capital of france?"
    assert group["note_count"] == 2
    assert [note["note_id"] for note in group["notes"]] == [
        str(first.note.id),
        str(second.note.id),
    ]
    # Oldest first is the keeper; previews carry the first field.
    assert group["notes"][0]["preview"] == "Capital of France?"
    assert group["notes"][0]["card_count"] == 1


def test_deleted_notes_are_excluded(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    second = _create(content, user, front="same")
    content.delete_note(user, second.note.id)

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["scanned"] == 1
    assert body["group_count"] == 0
    assert body["groups"] == []


def test_suspended_card_notes_stay_in_the_scan(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    second = _create(content, user, front="same")
    content.suspend_card(user, second.cards[0].card.id)

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["group_count"] == 1
    assert body["groups"][0]["note_count"] == 2


def test_group_cap_reports_the_true_totals(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    for name in ("alpha", "beta", "gamma"):
        _create(content, user, front=name)
        _create(content, user, front=name.upper())

    response = _scan(client, _basic_type_id(content, user), limit=1)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["group_count"] == 3
    assert body["duplicate_note_count"] == 3
    assert body["truncated"] is True
    assert len(body["groups"]) == 1


def test_member_cap_keeps_the_keeper_and_reports_totals(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    for _index in range(4):
        _create(content, user, front="same")

    response = _scan(client, _basic_type_id(content, user), member_limit=2)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["truncated"] is True
    assert body["group_count"] == 1
    assert body["duplicate_note_count"] == 3
    assert body["groups"][0]["note_count"] == 4
    assert len(body["groups"][0]["notes"]) == 2


def test_unknown_note_type_and_field_are_rejected(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    missing_type = _scan(client, str(uuid4()))
    assert missing_type.status_code == 404
    assert missing_type.json()["error"]["code"]

    missing_field = _scan(
        client,
        _basic_type_id(content, user),
        field="nope",
    )
    assert missing_field.status_code == 422
    assert missing_field.json()["error"]["code"]


def test_notes_are_user_scoped(
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    _create(content, user, front="same")
    note_type_id = content.get_note_type_by_key(user, "basic").id

    other = UserId(uuid4())
    scan = content.find_duplicate_notes(other, note_type_id, "front")

    # Built-in note types are shared, but another user sees none of these notes.
    assert scan.scanned == 0
    assert scan.groups == ()
