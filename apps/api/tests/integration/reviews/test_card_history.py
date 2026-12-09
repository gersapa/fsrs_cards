"""HTTP contract for the card review-history read model."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import PresetOptimization


def _create_basic(client: TestClient) -> dict:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "History question", "back": "Answer"},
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


def test_card_history_adds_cumulative_and_fsrs_facts(
    client: TestClient,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)
    _review(client, card_id, 3)

    response = client.get(f"/v1/cards/{card_id}/history")
    assert response.status_code == 200, response.text
    rows = response.json()

    assert len(rows) == 2
    # Newest first, matching the existing history contract.
    newest, oldest = rows
    assert [row["sequence"] for row in rows] == [1, 0]
    assert newest["reps"] == 2
    assert newest["lapses"] == 0
    assert newest["postponements"] == 0
    assert newest["review_type"] == "Learning"
    assert isinstance(newest["retrievability"], float)
    assert 0.0 <= newest["retrievability"] <= 1.0
    assert isinstance(newest["utc_offset_minutes"], int)
    assert newest["effective_desired_retention"] == pytest.approx(0.9)
    assert newest["retention_source"] == "preset"
    assert oldest["effective_desired_retention"] == pytest.approx(0.9)
    assert oldest["retention_source"] == "preset"

    # The first review has no prior stability, so no recall estimate exists,
    # and no earlier review scheduled an interval for it.
    assert oldest["sequence"] == 0
    assert oldest["reps"] == 1
    assert oldest["retrievability"] is None
    assert oldest["previous_scheduled_interval_seconds"] is None
    assert (
        newest["previous_scheduled_interval_seconds"]
        == oldest["scheduled_interval_seconds"]
    )

    limited = client.get(f"/v1/cards/{card_id}/history?limit=1").json()
    assert len(limited) == 1
    assert limited[0]["sequence"] == 1
    assert limited[0]["reps"] == 2
    # The page boundary must not drop the predecessor of its oldest row.
    assert (
        limited[0]["previous_scheduled_interval_seconds"]
        == oldest["scheduled_interval_seconds"]
    )


def test_card_history_keeps_each_reviews_desired_retention(
    client: TestClient,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)

    changed = client.put(
        f"/v1/cards/{card_id}/retention",
        json={"retention": 0.85},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["source"] == "card"

    _review(client, card_id, 3)

    rows = client.get(f"/v1/cards/{card_id}/history").json()
    newest, oldest = rows
    # The setting is captured on each log: the second review uses the card
    # override, while the first keeps the preset value it was graded under.
    assert newest["effective_desired_retention"] == pytest.approx(0.85)
    assert newest["retention_source"] == "card"
    assert oldest["effective_desired_retention"] == pytest.approx(0.9)
    assert oldest["retention_source"] == "preset"


def test_history_after_reset_has_no_previous_interval(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)

    reset = client.post(f"/v1/cards/{card_id}/reset")
    assert reset.status_code == 204, reset.text

    _review(client, card_id, 3)
    rows = client.get(f"/v1/cards/{card_id}/history").json()
    assert [row["sequence"] for row in rows] == [1, 0]
    # The reset re-dated the card, so the pre-reset interval owns nothing.
    assert rows[0]["previous_scheduled_interval_seconds"] is None


def _expected_retrievability(
    parameters: tuple[float, ...],
    stability: float,
    elapsed_days: int,
) -> float:
    decay = -parameters[20]
    factor = 0.9 ** (1 / decay) - 1
    return (1 + factor * elapsed_days / stability) ** decay


def test_history_retrievability_uses_the_logs_preset_version(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, 3)
    _review(client, card_id, 3)

    user_id = context.local_profile_id()
    with context.content_service.unit_of_work() as uow:
        preset = uow.presets.list_for_user(user_id)[0]
        old_parameters = tuple(preset.scheduler.parameters)
        new_parameters = (*old_parameters[:-1], 0.25)
        uow.presets.save(
            user_id,
            replace(
                preset,
                scheduler=replace(preset.scheduler, parameters=new_parameters),
                version=preset.version + 1,
                updated_at=datetime.now(UTC),
            ),
            expected_version=preset.version,
        )
        uow.optimizations.add(
            user_id,
            PresetOptimization(
                id=uuid4(),
                user_id=user_id,
                preset_id=preset.id,
                preset_version_before=preset.version,
                preset_version_after=preset.version + 1,
                review_count=0,
                card_count=0,
                duration_ms=0,
                parameters=new_parameters,
                previous_parameters=old_parameters,
                created_at=datetime.now(UTC),
            ),
        )
        uow.commit()

    _review(client, card_id, 3)
    rows = {
        row["sequence"]: row
        for row in client.get(f"/v1/cards/{card_id}/history").json()
    }
    older = rows[1]
    newer = rows[2]
    assert older["preset_version"] == preset.version
    assert newer["preset_version"] == preset.version + 1

    older_stability = rows[0]["stability_after"]
    assert older["retrievability"] == pytest.approx(
        _expected_retrievability(
            old_parameters,
            older_stability,
            older["elapsed_engine_days"],
        )
    )
    newer_stability = older["stability_after"]
    assert newer["retrievability"] == pytest.approx(
        _expected_retrievability(
            new_parameters,
            newer_stability,
            newer["elapsed_engine_days"],
        )
    )


def test_next_review_describes_the_waiting_schedule(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    new_card = client.get(f"/v1/cards/{card_id}/history/next")
    assert new_card.status_code == 200, new_card.text
    new_body = new_card.json()
    assert new_body["review_type"] == "New"
    # The Next row counts the repetition that is still to come.
    assert new_body["reps"] == 1
    assert new_body["lapses"] == 0
    assert new_body["scheduled_interval_seconds"] is None
    assert new_body["stability"] is None
    assert new_body["difficulty"] is None
    assert new_body["retrievability"] is None

    _review(client, card_id, 3)

    learning = client.get(f"/v1/cards/{card_id}/history/next").json()
    assert learning["review_type"] == "Learning"
    assert learning["reps"] == 2
    assert learning["scheduled_interval_seconds"] is not None
    assert 0 < learning["scheduled_interval_seconds"] < 86_400

    _review(client, card_id, 3)

    response = client.get(f"/v1/cards/{card_id}/history/next")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["review_type"] == "Review"
    assert body["reps"] == 3
    assert body["lapses"] == 0
    # The ideal interval is the one the newest review scheduled, not the
    # elapsed wait to the day-start due instant.
    newest = client.get(f"/v1/cards/{card_id}/history").json()[0]
    assert body["scheduled_interval_seconds"] == newest["scheduled_interval_seconds"]
    assert body["stability"] is not None
    assert body["difficulty"] is not None
    assert isinstance(body["retrievability"], float)
    assert body["utc_offset_minutes"] is not None


def test_next_review_reports_the_card_frame(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    new_frame = client.get(f"/v1/cards/{card_id}/history/next").json()["frame"]
    assert new_frame is not None
    assert new_frame["added_day"] == new_frame["edited_day"]
    assert new_frame["first_review_day"] is None
    assert new_frame["last_review_day"] is None

    _review(client, card_id, 3)
    _review(client, card_id, 3)

    rows = client.get(f"/v1/cards/{card_id}/history").json()
    frame = client.get(f"/v1/cards/{card_id}/history/next").json()["frame"]
    assert frame is not None
    assert frame["first_review_day"] == rows[-1]["study_day"]
    assert frame["last_review_day"] == rows[0]["study_day"]
    assert frame["added_day"] == new_frame["added_day"]
    assert frame["edited_day"] >= frame["added_day"]


def test_next_review_soft_deleted_card_has_no_frame(client: TestClient) -> None:
    note = _create_basic(client)
    card_id = note["cards"][0]["card_id"]

    assert client.delete(f"/v1/cards/{card_id}").status_code == 204
    response = client.get(f"/v1/cards/{card_id}/history/next")

    assert response.status_code == 200, response.text
    assert response.json()["frame"] is None
