"""HTTP contract for the card browser search endpoint."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _seed(client: TestClient) -> dict[str, object]:
    deck = client.get("/v1/decks").json()[0]
    basic = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography"],
            "priority": 4,
        },
    )
    assert basic.status_code == 201, basic.text
    cloze = client.post(
        "/v1/notes",
        json={
            "note_type": "cloze",
            "deck_id": deck["deck_id"],
            "fields": {"text": "Alpha {{c1::beta}} and {{c2::gamma}}"},
            "tags": ["Science"],
        },
    )
    assert cloze.status_code == 201, cloze.text
    return {
        "deck": deck,
        "basic": basic.json(),
        "cloze": cloze.json(),
    }


def _rows(client: TestClient, query: str = "", **params: object) -> list[dict[str, object]]:
    response = client.get(
        "/v1/browser/cards",
        params={"query": query, **params},
    )
    assert response.status_code == 200, response.text
    return response.json()["items"]


def test_browser_lists_one_row_per_card(client: TestClient) -> None:
    seeded = _seed(client)
    page = client.get("/v1/browser/cards").json()
    assert page["total"] == 3
    assert page["limit"] == 100
    assert page["offset"] == 0

    by_note = {row["note_id"]: row for row in page["items"]}
    basic = by_note[seeded["basic"]["note_id"]]
    assert basic["sort_field"] == "Capital of France?"
    assert basic["sort_field_name"] == "front"
    assert basic["answer"] == "Paris"
    assert basic["deck_path"] == "Default"
    assert basic["note_type"] == "basic"
    assert basic["note_type_name"] == "Basic"
    assert basic["priority"] == 4
    assert basic["tags"] == ["geography"]
    assert basic["state"] == 0

    assert len([row for row in page["items"] if row["note_id"] == seeded["cloze"]["note_id"]]) == 2


def test_search_terms_filter_cards(client: TestClient) -> None:
    _seed(client)
    assert len(_rows(client, "paris")) == 1
    assert len(_rows(client, "tag:science")) == 2
    assert len(_rows(client, "tag:geo")) == 1
    assert len(_rows(client, "note:cloze")) == 2
    assert len(_rows(client, "note:Basic")) == 1
    assert len(_rows(client, "deck:Default")) == 3
    assert len(_rows(client, "is:new")) == 3
    assert len(_rows(client, "prop:priority>=4")) == 1
    assert len(_rows(client, "tag:science or tag:geography")) == 3
    assert len(_rows(client, "-tag:science")) == 1
    assert _rows(client, "no-such-text") == []


def test_search_respects_suspension_flag_and_burial(client: TestClient) -> None:
    seeded = _seed(client)
    basic = seeded["basic"]
    card_id = basic["cards"][0]["card_id"]

    assert client.post(f"/v1/cards/{card_id}/suspend").status_code == 204
    suspended = _rows(client, "is:suspended")
    assert [row["card_id"] for row in suspended] == [card_id]

    assert client.put(f"/v1/cards/{card_id}/flag", json={"flag": 2}).status_code == 200
    flagged = _rows(client, "flag:2")
    assert [row["card_id"] for row in flagged] == [card_id]

    assert client.post(f"/v1/cards/{card_id}/bury").status_code == 204
    buried = _rows(client, "is:buried")
    assert [row["card_id"] for row in buried] == [card_id]

    assert client.delete(f"/v1/cards/{card_id}/suspend").status_code == 204
    assert _rows(client, "is:suspended") == []


def test_note_ids_restrict_rows_to_those_notes(client: TestClient) -> None:
    seeded = _seed(client)
    basic = seeded["basic"]
    cloze = seeded["cloze"]
    basic_note_id = basic["note_id"]  # type: ignore[index]
    cloze_note_id = cloze["note_id"]  # type: ignore[index]

    rows = _rows(client, note_ids=[basic_note_id])
    assert rows
    assert {row["note_id"] for row in rows} == {basic_note_id}
    assert len(rows) == len(basic["cards"])  # type: ignore[index]

    # An unknown id selects nothing; omitting the filter still lists the library.
    assert (
        _rows(client, note_ids=["00000000-0000-0000-0000-000000000000"]) == []
    )
    assert len(_rows(client)) == 3

    # The filter combines with the normal search grammar.
    assert _rows(client, "back:Paris", note_ids=[basic_note_id])
    assert _rows(client, "back:Paris", note_ids=[cloze_note_id]) == []


def test_sort_and_pagination(client: TestClient) -> None:
    _seed(client)
    response = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "desc", "limit": 1, "offset": 1},
    )
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["total"] == 3
    assert len(page["items"]) == 1

    ascending = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "asc"},
    ).json()["items"]
    descending = client.get(
        "/v1/browser/cards",
        params={"sort": "sort_field", "direction": "desc"},
    ).json()["items"]
    assert [row["card_id"] for row in ascending] == [
        row["card_id"] for row in reversed(descending)
    ]

    by_due = _rows(client, sort="due")
    assert len(by_due) == 3


def test_browser_counts_match_the_sidebar_filters(client: TestClient) -> None:
    seeded = _seed(client)
    card_id = seeded["basic"]["cards"][0]["card_id"]  # type: ignore[index]
    assert client.put(f"/v1/cards/{card_id}/flag", json={"flag": 2}).status_code == 200
    assert client.post(f"/v1/cards/{card_id}/bury").status_code == 204

    response = client.get("/v1/browser/counts")
    assert response.status_code == 200, response.text
    counts = response.json()

    for flag in range(0, 7):
        assert counts["flags"][str(flag)] == len(_rows(client, f"flag:{flag}"))
    assert counts["flags"]["2"] == 1
    assert counts["states"]["new"] == 3
    assert counts["states"]["buried"] == 1
    assert counts["decks"]["Default"] == 3
    assert counts["note_types"] == {"Basic": 1, "Cloze": 2}
    assert counts["today"]["added"] == 3
    assert counts["today"]["overdue"] == 0


def test_browser_counts_cover_edges_and_deck_rollup(client: TestClient) -> None:
    _seed(client)
    rows = _rows(client)
    first, second, third = (row["card_id"] for row in rows[:3])
    assert client.put(f"/v1/cards/{first}/flag", json={"flag": 7}).status_code == 200
    assert client.put(f"/v1/cards/{second}/flag", json={"flag": 2}).status_code == 200
    assert client.post(f"/v1/cards/{third}/suspend").status_code == 204
    assert client.post(f"/v1/cards/{second}/bury").status_code == 204

    parent = client.get("/v1/decks").json()[0]
    preset_id = client.get("/v1/presets").json()[0]["preset_id"]
    child = client.post(
        "/v1/decks",
        json={
            "name": "Child",
            "preset_id": preset_id,
            "parent_id": parent["deck_id"],
        },
    )
    assert child.status_code == 201, child.text
    child_id = child.json()["deck_id"]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": child_id,
            "fields": {"front": "child note", "back": "child answer"},
            "tags": [],
        },
    )
    assert created.status_code == 201, created.text

    counts = client.get("/v1/browser/counts").json()
    assert "7" not in counts["flags"]
    assert set(counts["flags"]) == {str(value) for value in range(0, 7)}
    assert counts["flags"]["0"] == 2
    assert counts["flags"]["2"] == 1
    assert counts["states"]["new"] == 4
    assert counts["states"]["suspended"] == 1
    assert counts["states"]["buried"] == 1
    assert counts["today"]["added"] == 4
    assert counts["today"]["edited"] == 4
    assert counts["today"]["studied"] == 0
    assert counts["today"]["overdue"] == 0
    assert counts["decks"] == {"Default": 4, f"{parent['name']}::Child": 1}
    assert counts["note_types"] == {"Basic": 2, "Cloze": 2}


def test_match_case_uses_raw_text(client: TestClient) -> None:
    _seed(client)
    assert len(_rows(client, "paris")) == 1
    assert (
        len(
            _rows(
                client,
                "paris",
                case_sensitive="true",
            )
        )
        == 0
    )
    assert (
        len(
            _rows(
                client,
                "Paris",
                case_sensitive="true",
            )
        )
        == 1
    )
    assert (
        len(
            _rows(
                client,
                "Par*",
                case_sensitive="true",
            )
        )
        == 1
    )
    assert (
        len(
            _rows(
                client,
                "par*",
                case_sensitive="true",
            )
        )
        == 0
    )


def test_invalid_query_uses_the_error_envelope(client: TestClient) -> None:
    _seed(client)
    response = client.get("/v1/browser/cards", params={"query": "is:unknown"})
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"]["code"] == "content_error"
    assert "is:unknown" in payload["error"]["message"] or "Unknown" in payload["error"]["message"]


def test_unknown_sort_column_is_rejected(client: TestClient) -> None:
    _seed(client)
    response = client.get("/v1/browser/cards", params={"sort": "nonsense"})
    assert response.status_code == 422
