"""Shared browser-search corpus for API and equivalence tests.

The corpus is deliberately data-only so the same queries and sorts can be run
against the Python evaluator and, from slice 2 of ADR 0076, the SQL path.
"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

QUERIES = (
    "",
    "paris",
    "PARIS",
    "capital",
    "Straße",
    "STRASSE",
    "alpha",
    "alpha beta",
    "capital or science",
    "-science",
    "(capital or science) -tag:geography",
    "front:capital",
    "back:paris",
    "text:alpha",
    "field_that_does_not_exist:value",
    "deck:Default",
    "deck:Default::Spanish",
    "deck:span",
    "note:basic",
    "note:Cloze",
    "tag:geography",
    "tag:geo",
    "tag:mark*",
    "is:new",
    "is:learn",
    "is:review",
    "is:due",
    "is:suspended",
    "is:buried",
    "is:flagged",
    "is:marked",
    "is:young",
    "is:mature",
    "flag:0",
    "flag:1",
    "added:1",
    "added:7",
    "edited:1",
    "rated:7",
    "due:0",
    "due:7",
    "prop:reps>=1",
    "prop:lapses=0",
    "prop:difficulty<5",
    "prop:stability>=21",
    "prop:priority>=1",
    "prop:due<=0",
    "prop:due<=0 -is:new -is:suspended -is:buried",
    "prop:due=0 -is:new -is:suspended -is:buried",
    "prop:due<0 -is:new -is:suspended -is:buried",
    "cap*",
    "c_pital",
    'field:front "capital of france"',
)

SORTS = (
    "sort_field",
    "answer",
    "card",
    "deck",
    "due",
    "state",
    "reps",
    "lapses",
    "difficulty",
    "stability",
    "priority",
    "flag",
    "added",
    "edited",
    "tags",
)


def seed_browser_corpus(client: TestClient) -> dict[str, Any]:
    """Create a varied library through the public API."""
    decks = client.get("/v1/decks").json()
    assert decks, "the bootstrap deck is required"
    deck_id = decks[0]["deck_id"]
    payloads = (
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Capital of France?", "back": "Paris"},
            "tags": ["Geography", "geo::europe"],
        },
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Straße", "back": "Street"},
            "tags": ["German"],
        },
        {
            "note_type": "basic",
            "deck_id": deck_id,
            "fields": {"front": "Alpha beta", "back": "Greek letters"},
            "tags": ["Science", "marker"],
        },
        {
            "note_type": "cloze",
            "deck_id": deck_id,
            "fields": {"text": "Alpha {{c1::beta}} and {{c2::gamma}}"},
            "tags": ["Science"],
        },
    )
    created = []
    for payload in payloads:
        response = client.post("/v1/notes", json=payload)
        assert response.status_code == 201, response.text
        created.append(response.json())
    rows = client.get("/v1/browser/cards", params={"limit": 500}).json()["items"]
    card_ids = [row["card_id"] for row in rows]
    assert len(card_ids) >= 4
    client.put(f"/v1/cards/{card_ids[0]}/flag", json={"flag": 2})
    client.put(f"/v1/cards/{card_ids[1]}/flag", json={"flag": 7})
    client.post(f"/v1/cards/{card_ids[2]}/suspend")
    client.post(f"/v1/cards/{card_ids[3]}/bury")
    client.put(f"/v1/notes/{created[0]['note_id']}/marked", json={"marked": True})
    return {"decks": decks, "notes": created, "card_ids": card_ids}


def page_signature(payload: dict[str, Any], *, limit: int = 100) -> tuple[int, ...]:
    """A comparable identity for a BrowserPageOut payload."""
    return (
        int(payload["total"]),
        int(payload["offset"]),
        int(payload["limit"]),
        *(str(row["card_id"]) for row in payload["items"][:limit]),
    )
