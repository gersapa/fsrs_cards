"""Importance tiers: labels, resolution, bulk actions, and the browser projection."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _default_deck(client: TestClient) -> dict[str, object]:
    return client.get("/v1/decks").json()[0]


def _preset_id(client: TestClient) -> str:
    return str(client.get("/v1/presets").json()[0]["preset_id"])


def _create_deck(
    client: TestClient,
    name: str,
    **fields: object,
) -> dict[str, object]:
    response = client.post(
        "/v1/decks",
        json={
            "name": name,
            "preset_id": _preset_id(client),
            **fields,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_note(
    client: TestClient,
    deck_id: str,
    *,
    importance_tier: str | None = None,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "note_type": "basic",
        "deck_id": deck_id,
        "fields": {"front": "Question", "back": "Answer"},
    }
    if importance_tier is not None:
        payload["importance_tier"] = importance_tier
    response = client.post("/v1/notes", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _browser_row(client: TestClient, note_id: str) -> dict[str, object]:
    response = client.get(
        "/v1/browser/cards",
        params={"note_ids": [note_id]},
    )
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert len(items) == 1
    return items[0]


def test_importance_labels_crud_and_monotonic_validation(
    client: TestClient,
) -> None:
    labels = client.get("/v1/importance-labels")
    assert labels.status_code == 200
    assert [
        (item["tier"], item["label"], item["value"])
        for item in labels.json()
    ] == [
        ("a", "Vital", 9.0),
        ("b", "High-Yield", 5.0),
        ("c", "Testable", 2.0),
    ]

    saved = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "Must know", "value": 9.5},
                {"tier": "b", "label": "Should know", "value": 6.0},
                {"tier": "c", "label": "Nice to know", "value": 1.5},
            ]
        },
    )
    assert saved.status_code == 200, saved.text
    assert [item["label"] for item in saved.json()] == [
        "Must know",
        "Should know",
        "Nice to know",
    ]
    assert [item["value"] for item in saved.json()] == [9.5, 6.0, 1.5]

    not_monotonic = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "A", "value": 2.0},
                {"tier": "b", "label": "B", "value": 5.0},
                {"tier": "c", "label": "C", "value": 9.0},
            ]
        },
    )
    assert not_monotonic.status_code == 422, not_monotonic.text

    missing_tier = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "A", "value": 9.0},
                {"tier": "b", "label": "B", "value": 5.0},
            ]
        },
    )
    assert missing_tier.status_code == 422, missing_tier.text

    two_decimals = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "A", "value": 9.05},
                {"tier": "b", "label": "B", "value": 5.0},
                {"tier": "c", "label": "C", "value": 2.0},
            ]
        },
    )
    assert two_decimals.status_code == 422, two_decimals.text

    # Card/note resolution reads the saved labels, not the seeded defaults.
    deck = _default_deck(client)
    note = _create_note(
        client,
        str(deck["deck_id"]),
        importance_tier="a",
    )
    card_id = str(note["cards"][0]["card_id"])
    resolved = client.get(f"/v1/cards/{card_id}/importance").json()
    assert (resolved["value"], resolved["label"]) == (9.5, "Must know")


def test_card_note_and_default_resolution_and_clearing(client: TestClient) -> None:
    root = _default_deck(client)
    child = _create_deck(
        client,
        "Child",
        parent_id=root["deck_id"],
    )
    note = _create_note(
        client,
        str(child["deck_id"]),
        importance_tier="a",
    )
    note_id = str(note["note_id"])
    card_id = str(note["cards"][0]["card_id"])

    note_resolution = client.get(f"/v1/notes/{note_id}/importance").json()
    assert (note_resolution["tier"], note_resolution["source"]) == ("a", "note")
    card_resolution = client.get(f"/v1/cards/{card_id}/importance").json()
    assert (card_resolution["tier"], card_resolution["source"]) == ("a", "note")
    assert card_resolution["label"] == "Vital"
    assert card_resolution["value"] == 9.0

    overridden = client.patch(
        f"/v1/cards/{card_id}/importance",
        json={"tier": "c"},
    )
    assert overridden.status_code == 200, overridden.text
    assert (overridden.json()["tier"], overridden.json()["source"]) == (
        "c",
        "card",
    )

    cleared_card = client.patch(
        f"/v1/cards/{card_id}/importance",
        json={"tier": None},
    )
    assert cleared_card.status_code == 200, cleared_card.text
    assert (cleared_card.json()["tier"], cleared_card.json()["source"]) == (
        "a",
        "note",
    )

    cleared_note = client.patch(
        f"/v1/notes/{note_id}/importance",
        json={"tier": None},
    )
    assert cleared_note.status_code == 200, cleared_note.text
    assert (cleared_note.json()["tier"], cleared_note.json()["source"]) == (
        "c",
        "default",
    )
    inherited = client.get(f"/v1/cards/{card_id}/importance").json()
    assert (inherited["tier"], inherited["source"]) == ("c", "default")

    # Moving decks no longer changes importance: clearing both overrides still
    # resolves to c.
    moved = client.patch(
        f"/v1/notes/{note_id}",
        json={"deck_id": root["deck_id"]},
    )
    assert moved.status_code == 200, moved.text
    after_move = client.get(f"/v1/cards/{card_id}/importance").json()
    assert (after_move["tier"], after_move["source"]) == ("c", "default")


def test_note_update_clears_tier_only_with_the_change_flag(
    client: TestClient,
) -> None:
    deck = _default_deck(client)
    note = _create_note(
        client,
        str(deck["deck_id"]),
        importance_tier="a",
    )
    note_id = str(note["note_id"])

    # Without the flag, an importance_tier in the body is ignored.
    unchanged = client.patch(
        f"/v1/notes/{note_id}",
        json={"importance_tier": "c"},
    )
    assert unchanged.status_code == 200, unchanged.text
    assert unchanged.json()["importance_tier"] == "a"

    # With the flag, null clears the explicit note tier back to Inherit.
    cleared = client.patch(
        f"/v1/notes/{note_id}",
        json={"importance_tier": None, "change_importance": True},
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["importance_tier"] is None
    assert client.get(f"/v1/notes/{note_id}/importance").json()["source"] == (
        "default"
    )


def test_label_edits_refresh_the_browser_value_average(
    client: TestClient,
) -> None:
    deck = _default_deck(client)
    note = _create_note(
        client,
        str(deck["deck_id"]),
        importance_tier="a",
    )
    assert _browser_row(client, str(note["note_id"]))[
        "importance_average"
    ] == 9.0

    saved = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "Vital", "value": 8.0},
                {"tier": "b", "label": "High-Yield", "value": 5.0},
                {"tier": "c", "label": "Testable", "value": 2.0},
            ]
        },
    )
    assert saved.status_code == 200, saved.text

    row = _browser_row(client, str(note["note_id"]))
    assert row["importance_average"] == 8.0
    assert row["importance_value"] == 8.0


def test_whitespace_only_importance_label_is_rejected(
    client: TestClient,
) -> None:
    rejected = client.put(
        "/v1/importance-labels",
        json={
            "labels": [
                {"tier": "a", "label": "   ", "value": 9.0},
                {"tier": "b", "label": "High", "value": 5.0},
                {"tier": "c", "label": "Low", "value": 2.0},
            ]
        },
    )
    assert rejected.status_code == 422, rejected.text


def test_deck_branch_importance_and_the_removed_default_field(
    client: TestClient,
) -> None:
    deck = _create_deck(
        client,
        "Branch",
        branch_importance=7.5,
        # Legacy clients may still send the removed field; it is ignored.
        default_importance_tier="a",
    )
    assert deck["branch_importance"] == 7.5
    assert "default_importance_tier" not in deck

    updated = client.patch(
        f"/v1/decks/{deck['deck_id']}",
        json={"branch_importance": 2.0, "default_importance_tier": None},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["branch_importance"] == 2.0
    assert "default_importance_tier" not in updated.json()

    invalid = client.post(
        "/v1/decks",
        json={
            "name": "Invalid",
            "preset_id": _preset_id(client),
            "branch_importance": 10.0,
        },
    )
    assert invalid.status_code == 422, invalid.text


def test_bulk_note_and_card_importance_inherit_override_and_clear(
    client: TestClient,
) -> None:
    deck = _default_deck(client)
    # basic_reversed renders one forward and one reverse card.
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_reversed",
            "deck_id": str(deck["deck_id"]),
            "fields": {"front": "Question", "back": "Answer"},
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    note_id = str(note["note_id"])
    card_ids = [str(card["card_id"]) for card in note["cards"]]
    assert len(card_ids) == 2

    inherited = client.post(
        "/v1/notes/bulk/importance",
        json={"note_ids": [note_id, note_id], "tier": "a"},
    )
    assert inherited.status_code == 200, inherited.text
    # Deduped: the same note ID is applied once.
    assert inherited.json() == {"notes": 1}
    for card_id in card_ids:
        resolved = client.get(f"/v1/cards/{card_id}/importance").json()
        assert (resolved["tier"], resolved["source"]) == ("a", "note")

    overridden = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [card_ids[0]], "tier": "c"},
    )
    assert overridden.status_code == 200, overridden.text
    assert overridden.json() == {"cards": 1}
    first = client.get(f"/v1/cards/{card_ids[0]}/importance").json()
    second = client.get(f"/v1/cards/{card_ids[1]}/importance").json()
    assert (first["tier"], first["source"]) == ("c", "card")
    assert (second["tier"], second["source"]) == ("a", "note")

    cleared_card = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [card_ids[0]], "tier": None},
    )
    assert cleared_card.status_code == 200, cleared_card.text
    assert cleared_card.json() == {"cards": 1}
    first = client.get(f"/v1/cards/{card_ids[0]}/importance").json()
    assert (first["tier"], first["source"]) == ("a", "note")

    cleared_note = client.post(
        "/v1/notes/bulk/importance",
        json={"note_ids": [note_id], "tier": None},
    )
    assert cleared_note.status_code == 200, cleared_note.text
    assert cleared_note.json() == {"notes": 1}
    for card_id in card_ids:
        resolved = client.get(f"/v1/cards/{card_id}/importance").json()
        assert (resolved["tier"], resolved["source"]) == ("c", "default")


def test_bulk_importance_rejects_unknown_ids_and_bad_payloads(
    client: TestClient,
) -> None:
    unknown = "00000000-0000-4000-8000-000000000000"
    missing_note = client.post(
        "/v1/notes/bulk/importance",
        json={"note_ids": [unknown], "tier": "a"},
    )
    assert missing_note.status_code == 404, missing_note.text
    missing_card = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [unknown], "tier": "a"},
    )
    assert missing_card.status_code == 404, missing_card.text

    empty_notes = client.post(
        "/v1/notes/bulk/importance",
        json={"note_ids": [], "tier": "a"},
    )
    assert empty_notes.status_code == 422, empty_notes.text
    empty_cards = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [], "tier": "a"},
    )
    assert empty_cards.status_code == 422, empty_cards.text

    bad_tier = client.post(
        "/v1/notes/bulk/importance",
        json={"note_ids": [unknown], "tier": "d"},
    )
    assert bad_tier.status_code == 422, bad_tier.text

    # The schema cap is 500; 501 IDs are rejected before any lookup.
    over_cap = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [unknown] * 501, "tier": "a"},
    )
    assert over_cap.status_code == 422, over_cap.text
    # Exactly 500 IDs pass validation (and then fail lookup).
    at_cap = client.post(
        "/v1/cards/bulk/importance",
        json={"card_ids": [unknown] * 500, "tier": "a"},
    )
    assert at_cap.status_code == 404, at_cap.text


def test_browser_projection_tracks_card_and_note_changes(
    client: TestClient,
) -> None:
    root = _default_deck(client)
    deck = _create_deck(
        client,
        "Projected",
        parent_id=root["deck_id"],
    )
    note = _create_note(client, str(deck["deck_id"]))
    note_id = str(note["note_id"])
    card_id = str(note["cards"][0]["card_id"])

    row = _browser_row(client, note_id)
    assert (row["importance_tier"], row["importance_source"]) == ("c", "default")
    assert row["importance_value"] == 2.0
    assert row["importance_label"] == "Testable"

    assert (
        client.patch(
            f"/v1/notes/{note_id}/importance",
            json={"tier": "a"},
        ).status_code
        == 200
    )
    row = _browser_row(client, note_id)
    assert (row["importance_tier"], row["importance_source"]) == ("a", "note")
    assert row["importance_value"] == 9.0

    assert (
        client.patch(
            f"/v1/cards/{card_id}/importance",
            json={"tier": "c"},
        ).status_code
        == 200
    )
    row = _browser_row(client, note_id)
    assert (row["importance_tier"], row["importance_source"]) == ("c", "card")

    assert (
        client.patch(
            f"/v1/cards/{card_id}/importance",
            json={"tier": None},
        ).status_code
        == 200
    )
    row = _browser_row(client, note_id)
    assert (row["importance_tier"], row["importance_source"]) == ("a", "note")

    assert (
        client.patch(
            f"/v1/notes/{note_id}/importance",
            json={"tier": None},
        ).status_code
        == 200
    )
    row = _browser_row(client, note_id)
    assert (row["importance_tier"], row["importance_source"]) == ("c", "default")
    assert row["importance_value"] == 2.0
    assert row["importance_label"] == "Testable"
