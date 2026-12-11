"""HTTP contract for the per-card forgetting curve."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(client: TestClient) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Curve question", "back": "Answer"},
            "importance_tier": "c",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review(client: TestClient, card_id: str, rating: int) -> dict:
    response = client.post(
        "/v1/reviews",
        json={
            "session_id": None,
            "card_id": card_id,
            "rating": rating,
            "review_log_id": str(uuid4()),
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def _curve(
    client: TestClient,
    card_id: str,
    *,
    range_: str = "all",
    mode: str = "first",
) -> dict:
    response = client.get(
        f"/v1/cards/{card_id}/forgetting-curve",
        params={"range": range_, "mode": mode},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_curve_matches_the_review_history(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)
    _review(client, card_id, 3)
    _review(client, card_id, 4)

    curve = _curve(client, card_id)
    history = client.get(f"/v1/cards/{card_id}/history").json()

    assert curve["range"] == "all"
    assert curve["mode"] == "first"
    assert curve["points"]
    assert curve["reviews"]
    assert curve["truncated"] is False

    times = [point["at"] for point in curve["points"]]
    assert times == sorted(times)
    assert 0.0 <= min(point["retrievability"] for point in curve["points"]) <= 1.0
    assert max(point["retrievability"] for point in curve["points"]) == 1.0
    assert all(point["stability"] > 0 for point in curve["points"])
    assert curve["points"][0]["retrievability"] == 1.0

    by_sequence = {review["sequence"]: review for review in curve["reviews"]}
    history_by_sequence = {row["sequence"]: row for row in history}
    assert set(by_sequence) == set(history_by_sequence)

    first_review = by_sequence[0]
    assert first_review["retrievability_before"] is None
    for sequence, review in by_sequence.items():
        row = history_by_sequence[sequence]
        assert review["stability_after"] == row["stability_after"]
        assert review["difficulty_after"] == row["difficulty_after"]
        if sequence == 0:
            continue
        assert review["retrievability_before"] is not None
        assert review["retrievability_before"] == row["retrievability"]


def test_curve_ranges_and_modes_share_all_time(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)
    _review(client, card_id, 3)

    all_first = _curve(client, card_id, range_="all", mode="first")
    all_last = _curve(client, card_id, range_="all", mode="last")
    assert all_first["domain_start"] == all_last["domain_start"]
    assert all_first["domain_end"] == all_last["domain_end"]
    assert all_first["mode"] == "first"
    assert all_last["mode"] == "last"

    week_first = _curve(client, card_id, range_="week", mode="first")
    week_last = _curve(client, card_id, range_="week", mode="last")
    assert week_first["range"] == "week"
    assert week_last["range"] == "week"
    assert week_first["domain_start"] is not None
    assert week_last["domain_start"] is not None


def test_never_reviewed_card_returns_an_empty_curve(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    curve = _curve(client, card_id)

    assert curve["points"] == []
    assert curve["reviews"] == []
    assert curve["domain_start"] is None
    assert curve["domain_end"] is None
    assert curve["forecast_end"] is None


def test_unknown_card_is_not_found(client: TestClient) -> None:
    response = client.get(f"/v1/cards/{uuid4()}/forgetting-curve")
    assert response.status_code == 404


def test_invalid_range_is_rejected(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    response = client.get(
        f"/v1/cards/{card_id}/forgetting-curve",
        params={"range": "decade"},
    )
    assert response.status_code == 422
