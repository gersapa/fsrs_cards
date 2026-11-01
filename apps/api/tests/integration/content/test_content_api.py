"""HTTP contract for the content API and the error envelope."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def test_note_types_and_bootstrap_defaults(client: TestClient) -> None:
    note_types = client.get("/v1/note-types")
    assert note_types.status_code == 200
    keys = {note_type["key"] for note_type in note_types.json()}
    assert keys == {"basic", "basic_reversed", "cloze", "multiple_choice"}

    decks = client.get("/v1/decks").json()
    assert len(decks) == 1
    assert decks[0]["name"] == "Default"

    presets = client.get("/v1/presets").json()
    assert len(presets) == 1
    assert presets[0]["version"] == 0

    settings = client.get("/v1/settings").json()
    assert settings["timezone"] == "UTC"

    labels = client.get("/v1/priority-labels").json()
    assert [label["priority"] for label in labels] == [1, 2, 3, 4, 5]


def test_note_authoring_flow(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]

    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography"],
            "priority": 4,
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["note_type"] == "basic"
    assert note["tags"] == ["geography"]
    assert len(note["cards"]) == 1
    assert note["cards"][0]["priority"] == 4
    card_id = note["cards"][0]["card_id"]

    fetched = client.get(f"/v1/notes/{note['note_id']}")
    assert fetched.status_code == 200
    assert fetched.json()["fields"]["back"] == "Paris"

    updated = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"fields": {"front": "Capital?", "back": "Paris"}, "priority": 5},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["fields"]["front"] == "Capital?"
    assert updated.json()["cards"][0]["priority"] == 5

    priority = client.get(f"/v1/cards/{card_id}/priority")
    assert priority.status_code == 200
    assert priority.json()["priority"] == 5

    retention = client.get(f"/v1/cards/{card_id}/retention")
    assert retention.status_code == 200, retention.text
    assert retention.json()["source"] == "preset"

    tags = client.get("/v1/tags").json()
    assert tags == [{"name": "geography", "note_count": 1}]

    deleted = client.delete(f"/v1/notes/{note['note_id']}")
    assert deleted.status_code == 204
    assert client.get(f"/v1/notes/{note['note_id']}").status_code == 404


def test_multiple_choice_api_flow(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {"prompt": "Which is prime?"},
            "options": [
                {"text": "2", "is_correct": True},
                {"text": "4", "is_correct": False},
                {"text": "6", "is_correct": False},
            ],
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert [option["text"] for option in note["options"]] == ["2", "4", "6"]
    assert len(note["cards"]) == 1


def test_validation_errors_use_the_envelope(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]

    unknown_type = client.post(
        "/v1/notes",
        json={
            "note_type": "mystery",
            "deck_id": deck["deck_id"],
            "fields": {},
        },
    )
    assert unknown_type.status_code == 404
    assert unknown_type.json()["error"]["code"] == "not_found"

    bad_options = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {"prompt": "Only one?"},
            "options": [{"text": "A", "is_correct": True}],
        },
    )
    assert bad_options.status_code == 422
    assert bad_options.json()["error"]["code"] == "validation_error"

    missing_note = client.get(f"/v1/notes/{uuid4()}")
    assert missing_note.status_code == 404

    bad_deck = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": str(uuid4()),
            "fields": {"front": "a", "back": "b"},
        },
    )
    assert bad_deck.status_code == 404


def test_presets_and_settings_api(client: TestClient) -> None:
    created = client.post(
        "/v1/presets",
        json={
            "name": "Exam",
            "desired_retention": 0.8,
            "learning_steps": [30],
            "relearning_steps": [60],
            "new_per_day": 5,
            "reviews_per_day": 50,
        },
    )
    assert created.status_code == 201, created.text
    preset = created.json()
    assert preset["desired_retention"] == 0.8

    updated = client.patch(
        f"/v1/presets/{preset['preset_id']}",
        json={"version": 0, "desired_retention": 0.85},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 1
    assert updated.json()["desired_retention"] == 0.85

    stale = client.patch(
        f"/v1/presets/{preset['preset_id']}",
        json={"version": 0, "name": "Stale"},
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "conflict"

    settings = client.get("/v1/settings").json()
    changed = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "timezone": "Europe/Berlin",
            "day_start_hour": 3,
        },
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["timezone"] == "Europe/Berlin"

    labels = client.get("/v1/priority-labels").json()
    saved = client.put(
        "/v1/priority-labels",
        json={"labels": [{"priority": item["priority"], "label": f"P{item['priority']}"} for item in labels]},
    )
    assert saved.status_code == 200
    assert [item["label"] for item in saved.json()] == ["P1", "P2", "P3", "P4", "P5"]


def test_groups_and_weight_profiles_api(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    group = client.post(
        "/v1/groups",
        json={
            "name": "Filter",
            "kind": "dynamic",
            "filter": {"schema_version": 1, "deck_ids": [deck["deck_id"]]},
            "retention_override": 0.8,
        },
    )
    assert group.status_code == 201, group.text
    group_id = group.json()["group_id"]
    assert client.get("/v1/groups").json()[0]["group_id"] == group_id
    assert client.delete(f"/v1/groups/{group_id}").status_code == 204

    profile = client.post(
        "/v1/weight-profiles",
        json={"name": "Weights", "weights": {deck["deck_id"]: 500}},
    )
    assert profile.status_code == 201, profile.text
    profile_id = profile.json()["profile_id"]
    assert client.get("/v1/weight-profiles").json()[0]["weights"] == {deck["deck_id"]: 500}
    assert client.delete(f"/v1/weight-profiles/{profile_id}").status_code == 204
