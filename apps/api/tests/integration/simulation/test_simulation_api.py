"""Read-only simulation API contract."""

from __future__ import annotations

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.simulation.scoped_uow import (
    SimulationUnitOfWorkFactory,
)


def _create_note(
    client: TestClient,
    front: str,
    *,
    deck_id: str | None = None,
) -> dict:
    decks = client.get("/v1/decks").json()
    target = deck_id or decks[0]["deck_id"]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": target,
            "fields": {"front": front, "back": "Answer"},
            "priority": 3,
        },
    )
    assert created.status_code == 201, created.text
    return created.json()


def _review_first(client: TestClient, card_id: str) -> None:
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
            "rating": 3,
            "review_log_id": str(uuid4()),
        },
    )
    assert reviewed.status_code == 200, reviewed.text


def _forecast(client: TestClient, **overrides: object) -> dict:
    payload = {"horizon_days": 7, "ratings": "good", "method": "schedule"}
    payload.update(overrides)
    response = client.post("/v1/simulation/forecast", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def test_forecast_reports_the_schedule_projection(client: TestClient) -> None:
    created = _create_note(client, "Simulation schedule")
    _review_first(client, created["cards"][0]["card_id"])

    body = _forecast(client)

    assert body["method"] == "schedule"
    assert body["card_count"] == 1
    assert body["horizon_days"] == 7
    assert len(body["days"]) == 7
    assert body["days"][0]["date"]
    assert body["days"][0]["static_due"] is not None
    assert body["assumptions"]["timezone_aware"] is True
    assert body["assumptions"]["fuzzing"] is False


def test_upstream_projection_is_labelled_separately(client: TestClient) -> None:
    _create_note(client, "Simulation upstream")

    body = _forecast(client, method="upstream")

    assert body["method"] == "upstream"
    assert body["assumptions"]["method"] == "upstream"
    assert all(day["static_due"] is None for day in body["days"])


def test_profile_forecast_is_reproducible_with_a_seed(
    client: TestClient,
) -> None:
    for index in range(3):
        _create_note(client, f"Seeded card {index}")

    first = _forecast(client, ratings="profile", seed=7)
    second = _forecast(client, ratings="profile", seed=7)

    assert first["days"] == second["days"]
    assert first["total_reviews"] == second["total_reviews"]


def test_forecast_excludes_suspended_and_buried_cards(
    client: TestClient,
) -> None:
    active = _create_note(client, "Active card")
    suspended = _create_note(client, "Suspended card")
    buried = _create_note(client, "Buried card")
    assert (
        client.post(
            f"/v1/cards/{suspended['cards'][0]['card_id']}/suspend"
        ).status_code
        == 204
    )
    assert (
        client.post(f"/v1/cards/{buried['cards'][0]['card_id']}/bury").status_code
        == 204
    )

    body = _forecast(client)

    assert body["card_count"] == 1
    assert active["cards"][0]["card_id"]


def test_forecast_scopes_to_a_deck_subtree_and_browser_query(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    created_deck = client.post(
        "/v1/decks",
        json={
            "name": "Simulation scope",
            "preset_id": deck["preset_id"],
        },
    )
    assert created_deck.status_code == 201, created_deck.text
    scoped_deck_id = created_deck.json()["deck_id"]
    _create_note(client, "Scoped token", deck_id=scoped_deck_id)
    _create_note(client, "Outside token")

    scoped = _forecast(client, deck_id=scoped_deck_id)
    queried = _forecast(client, query="Scoped token")

    assert scoped["card_count"] == 1
    assert queried["card_count"] == 1


def test_deck_retention_override_is_projected_onto_cards(
    context: AppContext,
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    created_deck = client.post(
        "/v1/decks",
        json={
            "name": "Retention scope",
            "preset_id": deck["preset_id"],
            "retention_override": 0.85,
        },
    )
    assert created_deck.status_code == 201, created_deck.text
    scoped_deck_id = UUID(created_deck.json()["deck_id"])
    _create_note(client, "Retention card", deck_id=str(scoped_deck_id))

    user = context.local_profile_id()
    factory = SimulationUnitOfWorkFactory(
        SqlContentUnitOfWorkFactory(context.session_factory),
        context.content_service,
        user,
        CardFilter(deck_ids=(scoped_deck_id,)),
        horizon_days=7,
        method="schedule",
        ratings="good",
        replicates=1,
    )
    with factory() as uow:
        cards = uow.cards.list_new_cards(user, limit=10)

    assert len(cards) == 1
    assert cards[0].retention_override == 0.85


def test_retention_grid_returns_a_budget_recommendation(
    client: TestClient,
) -> None:
    _create_note(client, "Retention grid")

    response = client.post(
        "/v1/simulation/retention",
        json={
            "retentions": [0.8, 0.9],
            "horizon_days": 7,
            "ratings": "good",
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["horizon_days"] == 7
    assert [point["retention"] for point in body["points"]] == [0.8, 0.9]
    assert body["recommended"]["method"] == "grid"
    assert body["recommended"]["feasible"] is True
    assert body["official_optimum"] is None


def test_request_bounds_are_enforced(client: TestClient) -> None:
    _create_note(client, "Bounds")

    assert client.post(
        "/v1/simulation/forecast", json={"horizon_days": 0}
    ).status_code == 422
    assert client.post(
        "/v1/simulation/forecast", json={"horizon_days": 366}
    ).status_code == 422
    assert client.post(
        "/v1/simulation/forecast", json={"replicates": 11}
    ).status_code == 422
    assert client.post(
        "/v1/simulation/retention", json={"retentions": [0.9]}
    ).status_code == 422
    assert client.post(
        "/v1/simulation/retention", json={"retentions": [0.5, 0.9]}
    ).status_code == 422
    assert client.post(
        "/v1/simulation/retention", json={"retentions": [0.9, 0.9]}
    ).status_code == 422


def test_forecast_does_not_write_card_or_settings_versions(
    context: AppContext,
    client: TestClient,
) -> None:
    created = _create_note(client, "Read only")
    card_id = CardId(UUID(created["cards"][0]["card_id"]))
    user = context.local_profile_id()

    def card_version() -> int:
        with context.uow_factory() as uow:
            card = uow.cards.get(user, card_id)
            assert card is not None
            return card.version

    before_card = card_version()
    before_settings = client.get("/v1/settings").json()

    _forecast(client)

    assert card_version() == before_card
    assert client.get("/v1/settings").json()["version"] == before_settings["version"]
