"""HTTP contract for the cards/notes Recycle Bin."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
    card_templates,
    notes,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs


def _deck(client: TestClient) -> dict:
    return client.get("/v1/decks").json()[0]


def _create_note(
    client: TestClient,
    *,
    note_type: str = "basic",
    front: str = "Question",
) -> dict:
    deck = _deck(client)
    created = client.post(
        "/v1/notes",
        json={
            "note_type": note_type,
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "priority": 3,
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review(client: TestClient, card_id: str) -> None:
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": card_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
        },
    )
    assert reviewed.status_code == 200, reviewed.text


def _count(context: AppContext, table: object) -> int:
    with context.session_factory() as session:
        return int(
            session.execute(select(func.count()).select_from(table)).scalar_one()
        )


def test_deleted_note_is_listed_and_restored(client: TestClient) -> None:
    note = _create_note(client, front="Restore me")

    deleted = client.delete(f"/v1/notes/{note['note_id']}")
    assert deleted.status_code == 204

    page = client.get("/v1/recycle-bin").json()
    assert page["counts"] == {"notes": 1, "cards": 0, "total": 1}
    entry = page["entries"][0]
    assert entry["kind"] == "note"
    assert entry["id"] == note["note_id"]
    assert entry["card_count"] == 1
    assert entry["blocked_reason"] is None
    assert entry["title"] == "Restore me"

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [note["note_id"]]},
    )
    assert restored.status_code == 200, restored.text
    body = restored.json()
    assert body == {
        "restored": [note["note_id"]],
        "blocked": [],
        "missing": [],
        "restored_cards": 1,
    }
    fetched = client.get(f"/v1/notes/{note['note_id']}")
    assert fetched.status_code == 200
    assert client.get("/v1/recycle-bin").json()["counts"]["total"] == 0


def test_one_card_of_a_multi_card_note_is_its_own_entry(
    client: TestClient,
) -> None:
    note = _create_note(client, note_type="basic_reversed", front="Two cards")
    assert len(note["cards"]) == 2
    removed = note["cards"][0]

    deleted = client.delete(f"/v1/cards/{removed['card_id']}")
    assert deleted.status_code == 204

    page = client.get("/v1/recycle-bin?kind=cards").json()
    assert page["counts"] == {"notes": 0, "cards": 1, "total": 1}
    entry = page["entries"][0]
    assert entry["kind"] == "card"
    assert entry["card_definition_id"] == removed["card_definition_id"]
    assert entry["card_id"] == removed["card_id"]
    assert entry["title"] == "Two cards"

    restored = client.post(
        "/v1/recycle-bin/cards/restore",
        json={"card_definition_ids": [entry["card_definition_id"]]},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["restored"] == [entry["card_definition_id"]]
    assert restored.json()["restored_cards"] == 1
    assert client.get(f"/v1/notes/{note['note_id']}").status_code == 200


def test_removing_the_last_definition_bins_the_note(client: TestClient) -> None:
    note = _create_note(client, front="Last card")
    definition_id = note["cards"][0]["card_definition_id"]

    deleted = client.delete(f"/v1/card-definitions/{definition_id}")
    assert deleted.status_code == 204

    page = client.get("/v1/recycle-bin").json()
    assert page["counts"]["notes"] == 1
    assert page["entries"][0]["kind"] == "note"
    assert page["entries"][0]["id"] == note["note_id"]

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [note["note_id"]]},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["restored_cards"] == 1


def test_permanent_delete_erases_content_and_review_history(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_note(client, front="Erase me")
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id)
    assert _count(context, review_logs) == 1

    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204
    purged = client.post(
        "/v1/recycle-bin/notes/purge",
        json={"note_ids": [note["note_id"]]},
    )
    assert purged.status_code == 200, purged.text
    body = purged.json()
    assert body["purged"] == [note["note_id"]]
    assert body["purged_cards"] == 1
    assert body["review_logs_deleted"] == 1
    assert _count(context, review_logs) == 0
    assert _count(context, cards) == 0
    assert _count(context, card_definitions) == 0
    assert _count(context, notes) == 0
    assert client.get("/v1/recycle-bin").json()["counts"]["total"] == 0


def test_permanent_card_delete_keeps_its_note_and_siblings(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_note(client, note_type="basic_reversed", front="Keep sibling")
    removed = note["cards"][0]
    _review(client, removed["card_id"])
    assert client.delete(f"/v1/cards/{removed['card_id']}").status_code == 204

    purged = client.post(
        "/v1/recycle-bin/cards/purge",
        json={"card_definition_ids": [removed["card_definition_id"]]},
    )
    assert purged.status_code == 200, purged.text
    assert purged.json()["purged_cards"] == 1
    assert purged.json()["review_logs_deleted"] == 1
    fetched = client.get(f"/v1/notes/{note['note_id']}")
    assert fetched.status_code == 200
    assert len(fetched.json()["cards"]) == 1
    assert _count(context, cards) == 1
    assert _count(context, review_logs) == 0


def test_empty_purges_every_user_deleted_entry(client: TestClient) -> None:
    first = _create_note(client, front="One")
    second = _create_note(client, note_type="basic_reversed", front="Two")
    assert client.delete(f"/v1/notes/{first['note_id']}").status_code == 204
    assert client.delete(f"/v1/cards/{second['cards'][0]['card_id']}").status_code == 204

    page = client.get("/v1/recycle-bin").json()
    assert page["counts"] == {"notes": 1, "cards": 1, "total": 2}

    emptied = client.post("/v1/recycle-bin/empty")
    assert emptied.status_code == 200, emptied.text
    body = emptied.json()
    assert body["notes_purged"] == 1
    assert body["cards_purged"] == 2
    assert client.get("/v1/recycle-bin").json()["counts"]["total"] == 0


def test_system_and_legacy_deletions_stay_out_of_the_bin(
    client: TestClient,
    context: AppContext,
) -> None:
    system = _create_note(client, front="System")
    legacy = _create_note(client, front="Legacy")
    assert client.delete(f"/v1/notes/{system['note_id']}").status_code == 204
    assert client.delete(f"/v1/notes/{legacy['note_id']}").status_code == 204

    with context.session_factory() as session:
        session.execute(
            update(notes)
            .where(notes.c.note_id == UUID(str(system["note_id"])))
            .values(deleted_reason="system", deletion_batch_id=None)
        )
        session.execute(
            update(notes)
            .where(notes.c.note_id == UUID(str(legacy["note_id"])))
            .values(deleted_reason=None, deletion_batch_id=None)
        )
        session.commit()

    assert client.get("/v1/recycle-bin").json()["counts"]["total"] == 0
    missing = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [system["note_id"], legacy["note_id"]]},
    )
    assert missing.status_code == 200
    assert len(missing.json()["missing"]) == 2


def test_restore_is_blocked_when_the_deck_is_deleted(client: TestClient) -> None:
    note = _create_note(client, front="Orphaned deck")
    deck = _deck(client)
    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204
    assert client.delete(f"/v1/decks/{deck['deck_id']}").status_code == 204

    page = client.get("/v1/recycle-bin").json()
    entry = page["entries"][0]
    assert entry["blocked_reason"] == "deck_deleted"

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [note["note_id"]]},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["blocked"] == [
        {"id": note["note_id"], "reason": "deck_deleted"}
    ]


def test_restore_is_blocked_when_the_template_was_removed(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_note(client, note_type="basic_reversed", front="Removed type")
    removed = note["cards"][0]
    assert client.delete(f"/v1/cards/{removed['card_id']}").status_code == 204
    with context.session_factory() as session:
        session.execute(
            update(card_templates).values(deleted_at=datetime.now(UTC))
        )
        session.commit()

    page = client.get("/v1/recycle-bin?kind=cards").json()
    entry = page["entries"][0]
    assert entry["blocked_reason"] == "template_removed"

    restored = client.post(
        "/v1/recycle-bin/cards/restore",
        json={"card_definition_ids": [removed["card_definition_id"]]},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["blocked"] == [
        {"id": removed["card_definition_id"], "reason": "template_removed"}
    ]


def test_library_json_preserves_recycle_bin_metadata(client: TestClient) -> None:
    note = _create_note(client, front="Transfer bin")
    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204

    payload = client.get("/v1/export/json").json()
    exported = next(item for item in payload["notes"] if item["guid"] == note["guid"])
    assert exported["deleted_reason"] == "user"
    assert exported["deletion_batch_id"] is not None
    card = exported["cards"][0]
    assert card["deleted_at"] is not None
    assert card["deleted_reason"] == "user"
    assert card["deletion_batch_id"] == exported["deletion_batch_id"]


def test_restore_reports_missing_and_cross_batch_cards_stay_binned(
    client: TestClient,
) -> None:
    note = _create_note(client, note_type="basic_reversed", front="Batch")
    first, second = note["cards"]
    assert client.delete(f"/v1/cards/{first['card_id']}").status_code == 204
    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204

    page = client.get("/v1/recycle-bin").json()
    assert page["counts"] == {"notes": 1, "cards": 1, "total": 2}

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [note["note_id"], str(uuid4())]},
    )
    assert restored.status_code == 200
    assert restored.json()["restored"] == [note["note_id"]]
    assert len(restored.json()["missing"]) == 1
    assert restored.json()["restored_cards"] == 1

    remaining = client.get("/v1/recycle-bin?kind=cards").json()
    assert remaining["counts"] == {"notes": 0, "cards": 1, "total": 1}
    assert remaining["entries"][0]["card_definition_id"] == first["card_definition_id"]
    assert remaining["entries"][0]["note_id"] == note["note_id"]
    assert second  # the batch card came back and is no longer an entry
