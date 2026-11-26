"""HTTP contract for the Overview panel widget figures."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from sqlalchemy import text, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.infrastructure.statistics.projections import (
    rebuild_user as rebuild_statistics_projections,
)


def _create_basic(client: TestClient, front: str) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": front, "back": "Answer"},
            "priority": 3,
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review(
    client: TestClient,
    card_id: str,
    *,
    rating: int = 3,
    duration_ms: int,
) -> None:
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201, started.text
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": card_id,
            "rating": rating,
            "review_log_id": str(uuid4()),
            "duration_ms": duration_ms,
        },
    )
    assert reviewed.status_code == 200, reviewed.text


def test_overview_reports_today_study_time_and_counts(
    client: TestClient,
) -> None:
    first = _create_basic(client, "Alpha question")
    _create_basic(client, "Beta question")
    _review(
        client,
        first["cards"][0]["card_id"],
        duration_ms=6000,
    )

    response = client.get("/v1/stats/overview")
    assert response.status_code == 200, response.text
    report = response.json()

    assert report["today"]
    assert report["studied_cards"] == 1
    assert report["studied_time_ms"] == 6000
    assert report["seconds_per_card"] == 6.0
    assert report["cards_per_minute"] == 10.0
    assert report["minutes_remaining"] == 1
    assert report["total_time_ms"] == 6000
    assert report["past_week_time_ms"] == 6000

    counts = report["counts"]
    assert counts["new"] == 1
    assert counts["total"] == counts["new"] + counts["due"]
    assert counts["due"] == counts["learn"] + counts["review"]
    assert counts["mature"] == 0
    assert counts["young"] == 0
    assert counts["cards"] == 2

    assert report["done_in_days"] == 1
    assert date.fromisoformat(report["done_on"]) == (
        date.fromisoformat(report["today"]) + timedelta(days=1)
    )

    heatmap = report["heatmap"]
    assert heatmap["active_days"] == 1
    assert heatmap["max_count"] == 1
    assert heatmap["daily_average"] == 1
    assert heatmap["days_learned_percent"] == 0
    assert heatmap["longest_streak"] == 1
    assert heatmap["current_streak"] == 1
    assert heatmap["days"] == [{"day": report["today"], "count": 1}]


def test_overview_counts_review_cards_due_later_today(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Due later today")
    card_id = UUID(note["cards"][0]["card_id"])
    now = datetime.now(UTC)
    user = context.local_profile_id()
    settings = context.content_service.get_settings(user)
    day_end = settings.calendar.day_end(settings.calendar.study_day(now))
    due = now + (day_end - now) / 2

    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == card_id)
            .values(state=State.REVIEW.value, due=due, stability=5.0)
        )
        session.commit()
        # The overview reads the derived browser projection; direct SQL writes
        # must refresh it just like a service write would.
        for (raw_user_id,) in session.execute(text("select user_id from users")):
            SqlBrowserIndexRepository(session).rebuild_user(
                UUID(str(raw_user_id))
            )
        session.commit()

    report = client.get("/v1/stats/overview").json()

    counts = report["counts"]
    assert (counts["new"], counts["learn"], counts["review"]) == (0, 0, 1)
    assert (counts["due"], counts["total"]) == (1, 1)
    assert counts["cards"] == 1

    due_scope = client.get(
        "/v1/stats/overview",
        params={"query": "prop:due=0 -is:new -is:suspended -is:buried"},
    ).json()["counts"]
    assert (due_scope["learn"], due_scope["review"]) == (0, 1)
    assert (due_scope["due"], due_scope["total"]) == (1, 1)


def test_overview_done_estimate_counts_each_deck_with_a_shared_preset(
    client: TestClient,
) -> None:
    decks = client.get("/v1/decks").json()
    default_deck = decks[0]
    second = client.post(
        "/v1/decks",
        json={
            "name": "Second",
            "preset_id": default_deck["preset_id"],
        },
    )
    assert second.status_code == 201, second.text
    preset = client.get("/v1/presets").json()[0]
    updated = client.patch(
        f"/v1/presets/{preset['preset_id']}",
        json={"version": preset["version"], "new_per_day": 2},
    )
    assert updated.status_code == 200, updated.text

    for deck in (default_deck, second.json()):
        for index in range(3):
            created = client.post(
                "/v1/notes",
                json={
                    "note_type": "basic",
                    "deck_id": deck["deck_id"],
                    "fields": {
                        "front": f"{deck['name']} {index}",
                        "back": "Answer",
                    },
                    "priority": 3,
                },
            )
            assert created.status_code == 201, created.text

    report = client.get("/v1/stats/overview").json()
    assert report["counts"]["new"] == 6
    # Two decks sharing the preset each contribute two new cards per day.
    assert report["done_in_days"] == 2


def test_overview_handles_an_empty_library(client: TestClient) -> None:
    report = client.get("/v1/stats/overview").json()

    assert report["studied_cards"] == 0
    assert report["studied_time_ms"] == 0
    assert report["seconds_per_card"] == 0.0
    assert report["cards_per_minute"] == 0.0
    assert report["minutes_remaining"] == 0
    assert report["total_time_ms"] == 0
    assert report["past_week_time_ms"] == 0
    assert report["counts"]["total"] == 0
    assert report["done_in_days"] == 0
    assert report["done_on"] == report["today"]
    assert report["heatmap"]["days"] == []
    assert report["heatmap"]["max_count"] == 0
    assert report["heatmap"]["days_learned_percent"] == 0
    assert report["heatmap"]["longest_streak"] == 0
    assert report["heatmap"]["current_streak"] == 0


def test_overview_scopes_to_a_deck_and_reports_its_title(
    client: TestClient,
) -> None:
    default_deck = client.get("/v1/decks").json()[0]
    presets = client.get("/v1/presets").json()
    created_deck = client.post(
        "/v1/decks",
        json={"name": "Scoped overview", "preset_id": presets[0]["preset_id"]},
    )
    assert created_deck.status_code == 201, created_deck.text
    deck = created_deck.json()

    default_note = _create_basic(client, "Default question")
    scoped_note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Scoped question", "back": "Answer"},
            "priority": 3,
        },
    )
    assert scoped_note.status_code == 201, scoped_note.text
    scoped = scoped_note.json()
    _review(client, default_note["cards"][0]["card_id"], duration_ms=1000)
    _review(client, scoped["cards"][0]["card_id"], duration_ms=5000)

    collection = client.get("/v1/stats/overview").json()
    assert collection["deck_id"] is None
    assert collection["title"] == "All Decks"
    assert collection["counts"]["cards"] == 2

    response = client.get(
        "/v1/stats/overview",
        params={"deck_id": deck["deck_id"]},
    )
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["deck_id"] == deck["deck_id"]
    assert report["title"] == "Scoped overview"
    assert report["counts"]["cards"] == 1
    assert report["studied_cards"] == 1
    assert report["studied_time_ms"] == 5000
    assert report["total_time_ms"] == 5000
    assert report["heatmap"]["active_days"] == 1
    assert report["heatmap"]["days"] == [
        {"day": report["today"], "count": 1}
    ]
    assert report["done_in_days"] is not None

    # A child deck and its parent deck share the parent's review history scope.
    child = client.post(
        "/v1/decks",
        json={
            "name": "Child",
            "parent_id": deck["deck_id"],
            "preset_id": presets[0]["preset_id"],
        },
    )
    assert child.status_code == 201, child.text
    parent_report = client.get(
        "/v1/stats/overview",
        params={"deck_id": deck["deck_id"]},
    ).json()
    assert parent_report["title"] == "Scoped overview"
    assert parent_report["counts"]["cards"] == 1

    missing = client.get(
        "/v1/stats/overview",
        params={"deck_id": str(uuid4())},
    )
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"

    # Keep the default deck referenced so the test documents both scopes.
    assert default_deck["deck_id"] != deck["deck_id"]


def test_overview_scopes_to_a_browser_query(client: TestClient) -> None:
    default_deck = client.get("/v1/decks").json()[0]

    def create(front: str, tags: list[str]) -> dict:
        response = client.post(
            "/v1/notes",
            json={
                "note_type": "basic",
                "deck_id": default_deck["deck_id"],
                "fields": {"front": front, "back": "Answer"},
                "tags": tags,
                "priority": 3,
            },
        )
        assert response.status_code == 201, response.text
        return response.json()

    parent = create("Parent question", ["physiology"])
    child = create("Child question", ["physiology::cardio"])
    other = create("Other question", ["other"])
    _review(client, parent["cards"][0]["card_id"], duration_ms=1000)
    _review(client, child["cards"][0]["card_id"], duration_ms=3000)
    _review(client, other["cards"][0]["card_id"], duration_ms=7000)

    response = client.get(
        "/v1/stats/overview",
        params={"query": "tag:physiology"},
    )
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["deck_id"] is None
    assert report["query"] == "tag:physiology"
    # The tag search includes descendant tags, matching the Browser tree.
    assert report["title"] == "physiology"
    assert report["counts"]["cards"] == 2
    assert report["studied_cards"] == 2
    assert report["studied_time_ms"] == 4000
    assert report["total_time_ms"] == 4000
    assert report["heatmap"]["days"] == [
        {"day": report["today"], "count": 2}
    ]
    assert report["done_in_days"] is not None

    collection = client.get("/v1/stats/overview").json()
    assert collection["query"] == ""
    assert collection["counts"]["cards"] == 3

    empty = client.get(
        "/v1/stats/overview",
        params={"query": "tag:missing"},
    ).json()
    assert empty["counts"]["cards"] == 0
    assert empty["done_in_days"] == 0
    assert empty["done_on"] == empty["today"]

    invalid = client.get(
        "/v1/stats/overview",
        params={"query": "("},
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "content_error"


def test_overview_defaults_to_the_last_year_and_loads_all_time_on_request(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Historic review")
    _review(client, note["cards"][0]["card_id"], duration_ms=9000)

    user = context.local_profile_id()
    settings = context.content_service.get_settings(user)
    today = settings.calendar.study_day(context.clock.now_utc()).value
    old_day = today - timedelta(days=400)
    with context.session_factory() as session:
        session.execute(
            update(review_logs)
            .where(review_logs.c.user_id == user)
            .values(study_day=old_day)
        )
        rebuild_statistics_projections(session, user)
        session.commit()

    bounded = client.get("/v1/stats/overview").json()
    # The default window excludes history older than 12 months.
    assert bounded["total_time_ms"] == 0
    assert bounded["heatmap"]["days"] == []

    all_time = client.get(
        "/v1/stats/overview",
        params={"all_time": "true"},
    ).json()
    assert all_time["total_time_ms"] == 9000
    # The heatmap stays a rolling 12 months even in all-time mode.
    assert all_time["heatmap"]["days"] == []


def test_overview_cache_hits_until_a_committed_write(
    client: TestClient,
    context: AppContext,
    monkeypatch,
) -> None:
    note = _create_basic(client, "Cached review")
    _review(client, note["cards"][0]["card_id"], duration_ms=1000)

    service = context.statistics_service
    original = service._repository.list_review_buckets
    calls: list[tuple] = []

    def counting(*args, **kwargs):
        calls.append((args, kwargs))
        return original(*args, **kwargs)

    monkeypatch.setattr(service._repository, "list_review_buckets", counting)

    first = client.get("/v1/stats/overview").json()
    second = client.get("/v1/stats/overview").json()
    assert first["total_time_ms"] == second["total_time_ms"] == 1000
    # The second read is served from the generation-keyed cache.
    assert len(calls) == 1

    # Any committed write bumps the library generation and invalidates it.
    _create_basic(client, "Cache trigger")
    client.get("/v1/stats/overview")
    assert len(calls) == 2
