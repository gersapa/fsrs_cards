"""HTTP contract for the graphics statistics report."""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient


def _create_basic(client: TestClient, front: str, back: str = "Answer") -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": back},
            "priority": 3,
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review_first(client: TestClient, card_id: str, rating: int = 3) -> None:
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201, started.text
    state = started.json()
    session_id = state["session"]["session_id"]
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": session_id,
            "card_id": card_id,
            "rating": rating,
            "review_log_id": str(uuid4()),
        },
    )
    assert reviewed.status_code == 200, reviewed.text


def test_graphics_stats_reports_every_section(client: TestClient) -> None:
    first = _create_basic(client, "Alpha question", "Alpha answer")
    _create_basic(client, "Beta question", "Beta answer")
    _review_first(client, first["cards"][0]["card_id"])

    response = client.get("/v1/stats/graphics")
    assert response.status_code == 200, response.text
    report = response.json()

    assert report["today"]
    assert report["deck_id"] is None
    assert report["today_stats"]["total"] == 1
    assert sum(
        category["count"] for category in report["today_stats"]["categories"]
    ) == 1
    assert report["card_counts"]["cards"] == 2
    assert report["card_counts"]["total"] == 2
    assert sum(slice_["count"] for slice_ in report["card_counts"]["slices"]) == 2
    assert report["reviews"]["total_reviews"] == 1
    assert report["answer_buttons"]["total"] == 1
    assert report["added"]["total"] == 2
    assert report["retention"]["rows"][0]["period"] == "Today"
    assert report["hourly_breakdown"]["total"] == 1
    assert len(report["hourly_breakdown"]["points"]) == 24
    assert len(report["calendar"]["days"]) == 1
    assert report["calendar"]["max_count"] == 1

    # Every displayed distribution is present even when it has no observations.
    for key in ("review_intervals", "card_stability"):
        assert set(report[key]) >= {"bins", "median", "p50", "p95", "total"}
    assert set(report["card_difficulty"]) >= {"bins", "median", "total"}
    assert set(report["card_retrievability"]) >= {
        "bins",
        "average",
        "estimated_knowledge",
        "cards",
        "notes",
    }


def test_card_counts_keep_buried_cards_and_hide_suspended_ones(
    client: TestClient,
) -> None:
    buried = _create_basic(client, "Buried")
    suspended = _create_basic(client, "Suspended")
    _create_basic(client, "Visible")

    assert (
        client.post(f"/v1/cards/{buried['cards'][0]['card_id']}/bury").status_code
        == 204
    )
    assert (
        client.post(
            f"/v1/cards/{suspended['cards'][0]['card_id']}/suspend"
        ).status_code
        == 204
    )

    counts = client.get("/v1/stats/graphics").json()["card_counts"]
    assert counts["cards"] == 3
    assert counts["total"] == 2
    assert counts["suspended"] == 1
    assert counts["buried"] == 1
    assert sum(slice_["count"] for slice_ in counts["slices"]) == 2
    assert sum(slice_["count"] for slice_ in counts["buried_slices"]) == 1


def test_graphics_stats_filters_by_search_and_deck(client: TestClient) -> None:
    first = _create_basic(client, "Alpha question")
    _create_basic(client, "Beta question")
    deck = client.get("/v1/decks").json()[0]

    searched = client.get(
        "/v1/stats/graphics",
        params={"search": "alpha", "deck_id": deck["deck_id"]},
    )
    assert searched.status_code == 200, searched.text
    report = searched.json()
    assert report["search"] == "alpha"
    assert report["deck_id"] == deck["deck_id"]
    assert report["card_counts"]["cards"] == 1

    missing = client.get("/v1/stats/graphics", params={"search": "nothing"})
    assert missing.status_code == 200
    assert missing.json()["card_counts"]["cards"] == 0

    assert first["cards"][0]["card_id"] != ""


def test_graphics_stats_accepts_every_window_control(client: TestClient) -> None:
    _create_basic(client, "Question")
    response = client.get(
        "/v1/stats/graphics",
        params={
            "history": "all",
            "future_window": "1y",
            "include_backlog": "false",
            "reviews_window": "all",
            "reviews_measure": "time",
            "intervals_range": "all",
            "stability_range": "50",
            "hourly_window": "1m",
            "buttons_window": "1y",
            "added_window": "all",
            "calendar_year": 2026,
        },
    )
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["reviews"]["measure"] == "time"
    assert report["review_intervals"]["range"] == "all"
    assert report["card_stability"]["range"] == "50"
    assert report["future_due"]["window_end"]
