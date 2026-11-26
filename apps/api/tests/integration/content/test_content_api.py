"""HTTP contract for the content API and the error envelope."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def test_note_types_and_bootstrap_defaults(client: TestClient) -> None:
    note_types = client.get("/v1/note-types")
    assert note_types.status_code == 200
    keys = {note_type["key"] for note_type in note_types.json()}
    assert keys == {
        "basic",
        "basic_optional_reversed",
        "basic_reversed",
        "basic_type_in_answer",
        "basic_user_ai_note",
        "cloze",
        "image_occlusion",
        "multiple_choice",
        "uworld_qbank",
        "uworld_tests",
    }

    decks = client.get("/v1/decks").json()
    assert len(decks) == 1
    assert decks[0]["name"] == "Default"

    presets = client.get("/v1/presets").json()
    assert len(presets) == 1
    assert presets[0]["version"] == 0

    settings = client.get("/v1/settings").json()
    assert settings["timezone"] == "UTC"

    labels = client.get("/v1/importance-labels").json()
    assert [label["tier"] for label in labels] == ["a", "b", "c"]
    assert [label["value"] for label in labels] == [9.0, 5.0, 2.0]


def test_note_authoring_flow(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]

    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography"],
            "importance_tier": "a",
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["note_type"] == "basic"
    assert note["tags"] == ["geography"]
    assert note["importance_tier"] == "a"
    assert len(note["cards"]) == 1
    assert note["cards"][0]["importance_tier"] == "a"
    assert note["cards"][0]["importance_source"] == "note"
    card_id = note["cards"][0]["card_id"]

    fetched = client.get(f"/v1/notes/{note['note_id']}")
    assert fetched.status_code == 200
    assert fetched.json()["fields"]["back"] == "Paris"

    updated = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={
            "fields": {"front": "Capital?", "back": "Paris"},
            "importance_tier": "b",
            "change_importance": True,
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["fields"]["front"] == "Capital?"
    assert updated.json()["cards"][0]["importance_tier"] == "b"

    importance = client.get(f"/v1/cards/{card_id}/importance")
    assert importance.status_code == 200
    assert importance.json()["tier"] == "b"
    assert importance.json()["source"] == "note"

    retention = client.get(f"/v1/cards/{card_id}/retention")
    assert retention.status_code == 200, retention.text
    assert retention.json()["source"] == "preset"

    tags = client.get("/v1/tags").json()
    assert tags == [{"name": "geography", "note_count": 1}]

    deleted = client.delete(f"/v1/notes/{note['note_id']}")
    assert deleted.status_code == 204
    assert client.get(f"/v1/notes/{note['note_id']}").status_code == 404


def test_basic_note_may_omit_and_later_clear_its_answer(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]

    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "What is FSRS?"},
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["fields"] == {
        "front": "What is FSRS?",
        "back": "",
        "source": "",
    }
    assert len(note["cards"]) == 1

    answered = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"fields": {"front": "What is FSRS?", "back": "A scheduler"}},
    )
    assert answered.status_code == 200, answered.text
    assert answered.json()["fields"]["back"] == "A scheduler"

    cleared = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"fields": {"front": "What is FSRS?", "back": ""}},
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["fields"]["back"] == ""


def test_delete_card_api_keeps_the_note(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "F", "back": "B"},
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert len(note["cards"]) == 2
    target = note["cards"][0]
    survivor = note["cards"][1]

    deleted = client.delete(f"/v1/cards/{target['card_id']}")
    assert deleted.status_code == 204

    remaining = client.get(f"/v1/notes/{note['note_id']}")
    assert remaining.status_code == 200
    assert [card["card_id"] for card in remaining.json()["cards"]] == [
        survivor["card_id"]
    ]

    again = client.delete(f"/v1/cards/{target['card_id']}")
    assert again.status_code == 404
    assert again.json()["error"]["code"] == "not_found"

    missing = client.delete(f"/v1/cards/{uuid4()}")
    assert missing.status_code == 404


def test_delete_card_api_removes_a_single_card_note(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Only", "back": "Card"},
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()

    deleted = client.delete(f"/v1/cards/{note['cards'][0]['card_id']}")
    assert deleted.status_code == 204
    # The last card takes its note with it.
    assert client.get(f"/v1/notes/{note['note_id']}").status_code == 404


def test_multiple_choice_api_flow(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "choice_3": "6",
                "correct": "a",
            },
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
            "fields": {"front": "Only one?", "choice_1": "A", "correct": "a"},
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

    labels = client.get("/v1/importance-labels").json()
    saved = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {
                    "tier": item["tier"],
                    "label": f"Tier {item['tier'].upper()}",
                    "value": item["value"],
                }
                for item in labels
            ]
        },
    )
    assert saved.status_code == 200, saved.text
    assert [item["label"] for item in saved.json()] == [
        "Tier A",
        "Tier B",
        "Tier C",
    ]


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


def test_card_actions_api(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Q", "back": "A"},
            "tags": ["keep"],
        },
    ).json()
    note_id = note["note_id"]
    card_id = note["cards"][0]["card_id"]

    assert client.get(f"/v1/cards/{card_id}/flag").json()["flag"] == 0
    flagged = client.put(f"/v1/cards/{card_id}/flag", json={"flag": 4})
    assert flagged.status_code == 200, flagged.text
    assert flagged.json()["flag"] == 4
    assert client.put(f"/v1/cards/{card_id}/flag", json={"flag": 0}).status_code == 200

    assert client.post(f"/v1/cards/{card_id}/bury").status_code == 204
    burial = client.get(f"/v1/cards/{card_id}/burial").json()
    assert burial["buried"] is True
    assert burial["until_day"] is not None
    assert client.delete(f"/v1/cards/{card_id}/bury").status_code == 204
    assert client.get(f"/v1/cards/{card_id}/burial").json()["buried"] is False

    assert client.post(f"/v1/notes/{note_id}/bury").status_code == 204
    assert client.get(f"/v1/cards/{card_id}/burial").json()["buried"] is True

    assert client.post(f"/v1/notes/{note_id}/suspend").status_code == 204
    assert client.get(f"/v1/cards/{card_id}/suspension").json()["suspended"] is True
    assert client.delete(f"/v1/notes/{note_id}/suspend").status_code == 204
    assert client.get(f"/v1/cards/{card_id}/suspension").json()["suspended"] is False

    marked = client.put(f"/v1/notes/{note_id}/marked", json={"marked": True})
    assert marked.status_code == 200, marked.text
    assert marked.json()["tags"] == ["keep", "marked"]
    unmarked = client.put(f"/v1/notes/{note_id}/marked", json={"marked": False})
    assert unmarked.json()["tags"] == ["keep"]

    assert client.post(f"/v1/cards/{card_id}/reset").status_code == 204
    assert client.get(f"/v1/notes/{note_id}").json()["cards"][0]["state"] == 0

    rejected = client.post(f"/v1/cards/{card_id}/reschedule", json={"days": 2})
    assert rejected.status_code == 422
    assert rejected.json()["error"]["code"] == "content_error"


def test_card_retention_override_api(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Q", "back": "A"},
        },
    ).json()
    card_id = note["cards"][0]["card_id"]

    inherited = client.get(f"/v1/cards/{card_id}/retention")
    assert inherited.status_code == 200
    assert inherited.json()["source"] == "preset"

    updated = client.put(f"/v1/cards/{card_id}/retention", json={"retention": 0.85})
    assert updated.status_code == 200, updated.text
    assert updated.json()["source"] == "card"
    assert abs(updated.json()["retention"] - 0.85) < 1e-9

    cleared = client.put(f"/v1/cards/{card_id}/retention", json={"retention": None})
    assert cleared.status_code == 200
    assert cleared.json()["source"] == "preset"

    rejected = client.put(f"/v1/cards/{card_id}/retention", json={"retention": 0.99})
    assert rejected.status_code == 422


def test_settings_carry_suggestion_settings(client: TestClient) -> None:
    settings = client.get("/v1/settings").json()
    assert settings["suggestions"] == {
        "max_tags": 7,
        "tag_min_similarity": 0.30,
        "max_decks": 4,
        "deck_min_similarity": 0.30,
    }

    updated = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "suggestions": {
                "max_tags": 9,
                "tag_min_similarity": 0.40,
                "max_decks": 6,
                "deck_min_similarity": 0.50,
            },
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["suggestions"] == {
        "max_tags": 9,
        "tag_min_similarity": 0.40,
        "max_decks": 6,
        "deck_min_similarity": 0.50,
    }

    partial = client.patch(
        "/v1/settings",
        json={
            "version": updated.json()["version"],
            "suggestions": {"max_tags": 10},
        },
    )
    assert partial.status_code == 200, partial.text
    assert partial.json()["suggestions"] == {
        "max_tags": 10,
        "tag_min_similarity": 0.40,
        "max_decks": 6,
        "deck_min_similarity": 0.50,
    }

    for field, value in (
        ("max_tags", 11),
        ("max_decks", 1),
        ("tag_min_similarity", 0.19),
        ("deck_min_similarity", 1.01),
    ):
        rejected = client.patch(
            "/v1/settings",
            json={
                "version": partial.json()["version"],
                "suggestions": {field: value},
            },
        )
        assert rejected.status_code == 422, (field, rejected.text)

    stale = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "suggestions": {"max_tags": 8},
        },
    )
    assert stale.status_code == 409


def test_settings_carry_browser_editor_preference(client: TestClient) -> None:
    settings = client.get("/v1/settings").json()
    assert settings["browser"] == {"editor_open": False}

    opened = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "browser": {"editor_open": True},
        },
    )
    assert opened.status_code == 200, opened.text
    assert opened.json()["browser"] == {"editor_open": True}

    partial = client.patch(
        "/v1/settings",
        json={
            "version": opened.json()["version"],
            "browser": {},
        },
    )
    assert partial.status_code == 200, partial.text
    assert partial.json()["browser"] == {"editor_open": True}

    closed = client.patch(
        "/v1/settings",
        json={
            "version": partial.json()["version"],
            "browser": {"editor_open": False},
        },
    )
    assert closed.status_code == 200, closed.text
    assert closed.json()["browser"] == {"editor_open": False}

    stale = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "browser": {"editor_open": True},
        },
    )
    assert stale.status_code == 409


def test_settings_carry_retention_choices(client: TestClient) -> None:
    settings = client.get("/v1/settings").json()
    assert settings["retention_options"] == [0.80, 0.85, 0.90, 0.95, 0.97]

    updated = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "retention_options": [0.80, 0.88, 0.95],
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["retention_options"] == [0.80, 0.88, 0.95]

    repeated = client.patch(
        "/v1/settings",
        json={
            "version": updated.json()["version"],
            "retention_options": [0.80, 0.80],
        },
    )
    assert repeated.status_code == 422


def test_settings_carry_review_rating_keys(client: TestClient) -> None:
    settings = client.get("/v1/settings").json()
    assert settings["rating_keys"] == {"1": "1", "2": "2", "3": "3", "4": "4"}

    updated = client.patch(
        "/v1/settings",
        json={
            "version": settings["version"],
            "rating_keys": {"1": "a", "2": "s", "3": "d", "4": "f"},
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["rating_keys"] == {"1": "a", "2": "s", "3": "d", "4": "f"}

    repeated = client.patch(
        "/v1/settings",
        json={
            "version": updated.json()["version"],
            "rating_keys": {"1": "a", "2": "a", "3": "d", "4": "f"},
        },
    )
    assert repeated.status_code == 422


def test_note_retention_override_round_trip(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Q", "back": "A"},
            "retention_override": 0.85,
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["retention_override"] == 0.85
    assert note["retention_mixed"] is False
    assert all(card["retention_override"] == 0.85 for card in note["cards"])
    note_id = note["note_id"]
    card_id = note["cards"][0]["card_id"]

    updated = client.patch(
        f"/v1/notes/{note_id}", json={"retention_override": 0.90}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["retention_override"] == 0.90

    cleared = client.patch(
        f"/v1/notes/{note_id}", json={"retention_override": None}
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["retention_override"] is None
    assert all(card["retention_override"] is None for card in cleared.json()["cards"])

    client.put(f"/v1/cards/{card_id}/retention", json={"retention": 0.88})
    mixed = client.get(f"/v1/notes/{note_id}").json()
    assert mixed["retention_override"] is None
    assert mixed["retention_mixed"] is True


def test_bulk_card_actions_api(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    target = client.post(
        "/v1/decks",
        json={"name": "Bulk target", "preset_id": deck["preset_id"]},
    )
    assert target.status_code == 201, target.text
    target_id = target.json()["deck_id"]

    notes = []
    for index in range(2):
        created = client.post(
            "/v1/notes",
            json={
                "note_type": "basic",
                "deck_id": deck["deck_id"],
                "fields": {"front": f"Bulk {index}", "back": "A"},
                "tags": ["keep"],
            },
        )
        assert created.status_code == 201, created.text
        notes.append(created.json())
    card_ids = [note["cards"][0]["card_id"] for note in notes]
    note_ids = [note["note_id"] for note in notes]

    flagged = client.post(
        "/v1/cards/bulk/flag",
        json={"card_ids": [*card_ids, card_ids[0]], "flag": 4},
    )
    assert flagged.status_code == 200, flagged.text
    assert flagged.json()["cards"] == 2
    assert flagged.json()["changes"] == [
        {"card_id": card_ids[0], "previous_flag": 0},
        {"card_id": card_ids[1], "previous_flag": 0},
    ]
    assert [
        client.get(f"/v1/cards/{card_id}/flag").json()["flag"]
        for card_id in card_ids
    ] == [4, 4]

    moved = client.post(
        "/v1/notes/bulk/deck",
        json={"note_ids": [*note_ids, note_ids[0]], "deck_id": target_id},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["notes"] == 2
    assert moved.json()["changes"] == [
        {"note_id": note_ids[0], "previous_deck_id": deck["deck_id"]},
        {"note_id": note_ids[1], "previous_deck_id": deck["deck_id"]},
    ]
    assert all(
        client.get(f"/v1/notes/{note_id}").json()["deck_id"] == target_id
        for note_id in note_ids
    )

    tagged = client.post(
        "/v1/notes/bulk/tags",
        json={"note_ids": note_ids, "tags": ["Bulk-Tag"]},
    )
    assert tagged.status_code == 200, tagged.text
    assert tagged.json()["notes"] == 2
    assert tagged.json()["changes"] == [
        {"note_id": note_ids[0], "added": ["bulk-tag"]},
        {"note_id": note_ids[1], "added": ["bulk-tag"]},
    ]
    assert all(
        "bulk-tag" in client.get(f"/v1/notes/{note_id}").json()["tags"]
        for note_id in note_ids
    )

    repeated = client.post(
        "/v1/notes/bulk/tags",
        json={"note_ids": note_ids, "tags": ["bulk-tag"]},
    )
    assert repeated.status_code == 200, repeated.text
    assert repeated.json() == {"notes": 0, "changes": []}

    restored_tags = client.post(
        "/v1/notes/bulk/tags/remove",
        json={
            "items": [
                {"note_id": item["note_id"], "tags": item["added"]}
                for item in tagged.json()["changes"]
            ]
        },
    )
    assert restored_tags.status_code == 200, restored_tags.text
    assert restored_tags.json() == {"notes": 2}
    assert all(
        client.get(f"/v1/notes/{note_id}").json()["tags"] == ["keep"]
        for note_id in note_ids
    )

    restored_decks = client.post(
        "/v1/notes/bulk/deck/restore",
        json={
            "items": [
                {
                    "note_id": item["note_id"],
                    "deck_id": item["previous_deck_id"],
                }
                for item in moved.json()["changes"]
            ]
        },
    )
    assert restored_decks.status_code == 200, restored_decks.text
    assert restored_decks.json() == {"notes": 2}
    assert all(
        client.get(f"/v1/notes/{note_id}").json()["deck_id"] == deck["deck_id"]
        for note_id in note_ids
    )

    restored_flags = client.post(
        "/v1/cards/bulk/flag/restore",
        json={
            "items": [
                {"card_id": card_id, "flag": 0} for card_id in card_ids
            ]
        },
    )
    assert restored_flags.status_code == 200, restored_flags.text
    assert restored_flags.json() == {"cards": 2}
    assert [
        client.get(f"/v1/cards/{card_id}/flag").json()["flag"]
        for card_id in card_ids
    ] == [0, 0]


def test_bulk_card_actions_validate_and_scope(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Q", "back": "A"},
        },
    ).json()
    card_id = note["cards"][0]["card_id"]
    note_id = note["note_id"]

    assert (
        client.post(
            "/v1/cards/bulk/flag",
            json={"card_ids": [], "flag": 2},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/cards/bulk/flag",
            json={"card_ids": [card_id], "flag": 8},
        ).status_code
        == 422
    )
    missing = client.post(
        "/v1/cards/bulk/flag",
        json={"card_ids": [str(uuid4())], "flag": 2},
    )
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"

    unknown_deck = client.post(
        "/v1/notes/bulk/deck",
        json={"note_ids": [note_id], "deck_id": str(uuid4())},
    )
    assert unknown_deck.status_code == 404

    assert (
        client.post(
            "/v1/notes/bulk/tags",
            json={"note_ids": [note_id], "tags": []},
        ).status_code
        == 422
    )

    assert (
        client.post(
            "/v1/cards/bulk/flag/restore",
            json={"items": []},
        ).status_code
        == 422
    )
    missing_restore = client.post(
        "/v1/cards/bulk/flag/restore",
        json={"items": [{"card_id": str(uuid4()), "flag": 0}]},
    )
    assert missing_restore.status_code == 404
    assert missing_restore.json()["error"]["code"] == "not_found"

    unknown_deck_restore = client.post(
        "/v1/notes/bulk/deck/restore",
        json={
            "items": [{"note_id": note_id, "deck_id": str(uuid4())}]
        },
    )
    assert unknown_deck_restore.status_code == 404

    assert (
        client.post(
            "/v1/notes/bulk/tags/remove",
            json={"items": [{"note_id": note_id, "tags": []}]},
        ).status_code
        == 422
    )
