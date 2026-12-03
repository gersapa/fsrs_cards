"""HTTP contract for the FSRS Stats Steps report."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs


def _create_card(client: TestClient, front: str) -> tuple[UUID, UUID]:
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
    note = created.json()
    return UUID(note["note_id"]), UUID(note["cards"][0]["card_id"])


def _card_preset(context: AppContext, card_id: UUID) -> UUID:
    with context.session_factory() as session:
        return session.execute(
            select(cards.c.preset_id).where(cards.c.card_id == card_id)
        ).scalar_one()


def _study_today(client: TestClient, context: AppContext, user: UserId) -> date:
    # The first settings read bootstraps the local profile's defaults.
    assert client.get("/v1/settings").status_code == 200
    now = context.clock.now_utc()
    return context.content_service.get_settings(user).calendar.study_day(now).value


def _insert_logs(
    context: AppContext,
    *,
    user: UserId,
    card_id: UUID,
    preset_id: UUID,
    start: datetime,
    entries: list[tuple[int, int, int]],
    sequence_start: int = 0,
) -> None:
    with context.session_factory() as session:
        for index, (offset, rating, state_before) in enumerate(entries):
            review_time = start + timedelta(seconds=offset)
            session.execute(
                insert(review_logs).values(
                    log_id=uuid4(),
                    user_id=user,
                    card_id=card_id,
                    preset_id=preset_id,
                    preset_version=0,
                    sequence=sequence_start + index,
                    parameters_hash="0" * 64,
                    rating=rating,
                    review_time=review_time,
                    study_day=review_time.date(),
                    timezone="UTC",
                    day_start_hour=4,
                    utc_offset_minutes=0,
                    elapsed_study_days=0,
                    elapsed_engine_days=0,
                    effective_desired_retention=0.9,
                    retention_source=2,
                    state_before=state_before,
                    step_before=None,
                    stability_before=None,
                    difficulty_before=None,
                    state_after=2,
                    step_after=None,
                    stability_after=1.0,
                    difficulty_after=5.0,
                    scheduled_interval_days=1,
                    scheduled_interval_seconds=86400,
                    duration_ms=None,
                    created_at=review_time,
                )
            )
        session.commit()


def _seed_four_cards(
    client: TestClient,
    context: AppContext,
    prefix: str,
    entries: list[tuple[int, int, int]],
    start: datetime,
) -> tuple[UUID, list[UUID]]:
    user = context.local_profile_id()
    card_ids: list[UUID] = []
    preset_id: UUID | None = None
    for index in range(4):
        _, card_id = _create_card(client, f"{prefix} {index}")
        card_ids.append(card_id)
        preset_id = _card_preset(context, card_id)
        _insert_logs(
            context,
            user=user,
            card_id=card_id,
            preset_id=preset_id,
            start=start,
            entries=entries,
        )
    assert preset_id is not None
    return preset_id, card_ids


def test_steps_report_extracts_all_six_groups(client: TestClient, context: AppContext) -> None:
    start = datetime.combine(
        date.today() - timedelta(days=2),
        time(12),
        tzinfo=UTC,
    )
    preset_id, _ = _seed_four_cards(
        client,
        context,
        "Again",
        [(0, 1, 0), (60, 3, 1)],
        start,
    )
    _seed_four_cards(client, context, "Hard", [(0, 2, 0), (120, 3, 1)], start)
    _seed_four_cards(client, context, "Good", [(0, 3, 0), (90, 1, 1)], start)
    _seed_four_cards(
        client,
        context,
        "AgainThenGood",
        [(0, 1, 0), (30, 3, 1), (3630, 3, 2)],
        start,
    )
    _seed_four_cards(
        client,
        context,
        "GoodThenAgain",
        [(0, 3, 0), (30, 1, 1), (7230, 3, 3)],
        start,
    )
    _seed_four_cards(client, context, "Lapse", [(0, 1, 2), (600, 3, 3)], start)

    response = client.get(
        "/v1/stats/steps",
        params={
            "preset_id": str(preset_id),
            "range": "all",
            "desired_retention": 0.9,
        },
    )
    assert response.status_code == 200, response.text
    report = response.json()

    assert report["preset_id"] == str(preset_id)
    assert report["preset_name"]
    assert report["range"] == "all"
    assert report["desired_retention"] == 0.9

    rows = {row["key"]: row for row in report["rows"]}
    assert list(rows) == [
        "again",
        "hard",
        "good",
        "again-then-good",
        "good-then-again",
        "lapse",
    ]
    assert rows["again"]["count"] == 8
    assert rows["again"]["delay_q1_seconds"] == 30
    assert rows["hard"]["delay_q1_seconds"] == 120
    assert rows["good"]["count"] == 8
    assert rows["good"]["delay_q1_seconds"] == 30
    assert rows["again-then-good"]["delay_q1_seconds"] == 3600
    assert rows["good-then-again"]["delay_q1_seconds"] == 7200
    assert rows["lapse"]["delay_q1_seconds"] == 600
    assert rows["again"]["r1"] == 1.0
    assert rows["good"]["retention"] == 0.0
    assert all(row["available"] for row in rows.values())

    # Every group has fewer than 100 samples, so the recommendations defer to
    # the current settings.
    assert report["learning"]["status"] == "insufficient"
    assert report["relearning"]["status"] == "insufficient"


def test_steps_report_range_filters_on_the_anchor(
    client: TestClient,
    context: AppContext,
) -> None:
    user = context.local_profile_id()
    today = _study_today(client, context, user)
    recent = datetime.combine(today - timedelta(days=5), time(12), tzinfo=UTC)
    old = datetime.combine(today - timedelta(days=40), time(12), tzinfo=UTC)
    preset_id: UUID | None = None
    for index in range(2):
        _, card_id = _create_card(client, f"Recent {index}")
        preset_id = _card_preset(context, card_id)
        _insert_logs(
            context,
            user=user,
            card_id=card_id,
            preset_id=preset_id,
            start=recent,
            entries=[(0, 1, 0), (60, 3, 1)],
        )
    for index in range(2):
        _, card_id = _create_card(client, f"Old {index}")
        preset_id = _card_preset(context, card_id)
        _insert_logs(
            context,
            user=user,
            card_id=card_id,
            preset_id=preset_id,
            start=old,
            entries=[(0, 1, 0), (60, 3, 1)],
        )
    assert preset_id is not None

    last_month = client.get(
        "/v1/stats/steps",
        params={"preset_id": str(preset_id), "range": "1m"},
    )
    assert last_month.status_code == 200, last_month.text
    recent_again = next(
        row for row in last_month.json()["rows"] if row["key"] == "again"
    )
    assert recent_again["count"] == 2

    all_time = client.get(
        "/v1/stats/steps",
        params={"preset_id": str(preset_id), "range": "all"},
    )
    assert all_time.status_code == 200, all_time.text
    all_again = next(
        row for row in all_time.json()["rows"] if row["key"] == "again"
    )
    assert all_again["count"] == 4


def test_steps_report_scopes_by_the_cards_current_preset(
    client: TestClient,
    context: AppContext,
) -> None:
    user = context.local_profile_id()
    first_preset = client.get("/v1/presets").json()[0]["preset_id"]
    second = client.post(
        "/v1/presets",
        json={"name": "Steps stats scope", "desired_retention": 0.85},
    )
    assert second.status_code == 201, second.text
    second_preset = second.json()["preset_id"]

    _, card_id = _create_card(client, "Moved card")
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == card_id)
            .values(preset_id=UUID(second_preset))
        )
        session.commit()

    start = datetime.combine(
        _study_today(client, context, user) - timedelta(days=1),
        time(12),
        tzinfo=UTC,
    )
    # The review-time preset is deliberately the first one; the report must use
    # the card's current preset.
    _insert_logs(
        context,
        user=user,
        card_id=card_id,
        preset_id=UUID(first_preset),
        start=start,
        entries=[(0, 1, 0), (60, 3, 1)],
    )

    first_report = client.get(
        "/v1/stats/steps",
        params={"preset_id": first_preset, "range": "all"},
    )
    assert first_report.status_code == 200, first_report.text
    assert next(
        row for row in first_report.json()["rows"] if row["key"] == "again"
    )["count"] == 0

    second_report = client.get(
        "/v1/stats/steps",
        params={"preset_id": second_preset, "range": "all"},
    )
    assert second_report.status_code == 200, second_report.text
    assert next(
        row for row in second_report.json()["rows"] if row["key"] == "again"
    )["count"] == 1


def test_steps_report_excludes_recycle_bin_history(
    client: TestClient,
    context: AppContext,
) -> None:
    user = context.local_profile_id()
    note_id, card_id = _create_card(client, "Deleted note")
    preset_id = _card_preset(context, card_id)
    start = datetime.combine(
        _study_today(client, context, user) - timedelta(days=1),
        time(12),
        tzinfo=UTC,
    )
    _insert_logs(
        context,
        user=user,
        card_id=card_id,
        preset_id=preset_id,
        start=start,
        entries=[(0, 1, 0), (60, 3, 1)],
    )
    deleted = client.delete(f"/v1/notes/{note_id}")
    assert deleted.status_code in (200, 204), deleted.text

    report = client.get(
        "/v1/stats/steps",
        params={"preset_id": str(preset_id), "range": "all"},
    )
    assert report.status_code == 200, report.text
    assert next(
        row for row in report.json()["rows"] if row["key"] == "again"
    )["count"] == 0


def test_steps_report_rejects_an_unknown_preset(client: TestClient) -> None:
    response = client.get(
        "/v1/stats/steps",
        params={"preset_id": str(uuid4()), "range": "all"},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def _insert_activity(
    context: AppContext,
    *,
    user: UserId,
    card_id: UUID,
    preset_id: UUID,
    rows: list[tuple[datetime, int, int, int, int, int]],
    sequence_start: int = 100,
) -> None:
    """Insert review logs with explicit elapsed days and durations."""

    with context.session_factory() as session:
        for index, (review_time, rating, state_before, state_after, elapsed, duration) in enumerate(
            rows
        ):
            session.execute(
                insert(review_logs).values(
                    log_id=uuid4(),
                    user_id=user,
                    card_id=card_id,
                    preset_id=preset_id,
                    preset_version=0,
                    sequence=sequence_start + index,
                    parameters_hash="0" * 64,
                    rating=rating,
                    review_time=review_time,
                    study_day=review_time.date(),
                    timezone="UTC",
                    day_start_hour=4,
                    utc_offset_minutes=0,
                    elapsed_study_days=elapsed,
                    elapsed_engine_days=elapsed,
                    effective_desired_retention=0.9,
                    retention_source=2,
                    state_before=state_before,
                    step_before=None,
                    stability_before=None,
                    difficulty_before=None,
                    state_after=state_after,
                    step_after=None,
                    stability_after=1.0,
                    difficulty_after=5.0,
                    scheduled_interval_days=1,
                    scheduled_interval_seconds=86400,
                    duration_ms=duration,
                    created_at=review_time,
                )
            )
        session.commit()


def test_steps_report_builds_today_retention_and_summary(
    client: TestClient,
    context: AppContext,
) -> None:
    user = context.local_profile_id()
    _, card_id = _create_card(client, "Activity")
    preset_id = _card_preset(context, card_id)
    today = _study_today(client, context, user)
    noon = time(12)
    day = datetime.combine(today, noon, tzinfo=UTC)
    _insert_activity(
        context,
        user=user,
        card_id=card_id,
        preset_id=preset_id,
        rows=[
            (day - timedelta(days=2), 3, 2, 2, 5, 10_000),
            (day - timedelta(days=1), 3, 2, 2, 30, 60_000),
            (day, 1, 2, 3, 120, 120_000),
            (day + timedelta(seconds=1), 3, 0, 2, 0, 30_000),
            (day + timedelta(seconds=2), 3, 3, 2, 1, 30_000),
        ],
    )
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == card_id)
            .values(state=2, stability=10.0, last_review=day)
        )
        session.commit()

    response = client.get(
        "/v1/stats/steps",
        params={"preset_id": str(preset_id), "range": "all"},
    )
    assert response.status_code == 200, response.text
    report = response.json()

    cells = {cell["key"]: cell for cell in report["today_table"]}
    assert cells["past-day"]["passed_reviews"] == 2
    assert cells["past-day"]["flunked_reviews"] == 1
    assert cells["past-day"]["true_retention"] == 0.0
    assert cells["past-day"]["supermature_rate"] == 0.0
    assert cells["past-day"]["new_cards_learned"] == 1
    assert cells["past-day"]["cards_relearned"] == 1
    assert cells["past-week"]["true_retention"] == 2 / 3
    assert cells["past-month"]["passed_reviews"] == 4

    rows = {row["key"]: row for row in report["retention"]}
    assert rows["today"]["young_passed"] == 0
    assert rows["today"]["mature_failed"] == 1
    assert rows["today"]["total"] == 0.0
    assert rows["last-week"]["young_passed"] == 1
    assert rows["last-week"]["mature_passed"] == 1
    assert rows["last-week"]["mature_failed"] == 1
    assert rows["last-week"]["learned"] == 1
    assert rows["last-week"]["relearned"] == 1

    assert report["summary"]["studied_cards"] == 1
    assert report["summary"]["total_review_time_seconds"] == 250.0
    assert report["summary"]["knowledge_acquisition_rate"] is not None


def test_steps_report_supports_the_whole_collection(
    client: TestClient,
    context: AppContext,
) -> None:
    user = context.local_profile_id()
    first_preset = client.get("/v1/presets").json()[0]
    second = client.post(
        "/v1/presets",
        json={"name": "Second preset", "desired_retention": 0.85},
    )
    assert second.status_code == 201, second.text
    second_preset = second.json()["preset_id"]

    today = _study_today(client, context, user)
    start = datetime.combine(today - timedelta(days=1), time(12), tzinfo=UTC)
    _, first_card = _create_card(client, "First preset card")
    _insert_logs(
        context,
        user=user,
        card_id=first_card,
        preset_id=UUID(first_preset["preset_id"]),
        start=start,
        entries=[(0, 1, 0), (60, 3, 1)],
    )
    _, second_card = _create_card(client, "Second preset card")
    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.card_id == second_card)
            .values(preset_id=UUID(second_preset))
        )
        session.commit()
    _insert_logs(
        context,
        user=user,
        card_id=second_card,
        preset_id=UUID(second_preset),
        start=start,
        entries=[(0, 1, 0), (60, 3, 1)],
    )

    collection = client.get(
        "/v1/stats/steps",
        params={"scope": "collection", "range": "all"},
    )
    assert collection.status_code == 200, collection.text
    payload = collection.json()
    assert payload["scope"] == "collection"
    assert payload["preset_id"] is None
    assert payload["preset_name"] == "All presets"
    assert payload["basis_preset_name"] == first_preset["name"]
    again = next(row for row in payload["rows"] if row["key"] == "again")
    assert again["count"] == 2

    scoped = client.get(
        "/v1/stats/steps",
        params={"preset_id": second_preset, "range": "all"},
    )
    assert scoped.status_code == 200, scoped.text
    assert next(
        row for row in scoped.json()["rows"] if row["key"] == "again"
    )["count"] == 1


def test_steps_report_requires_a_preset_for_preset_scope(
    client: TestClient,
) -> None:
    response = client.get("/v1/stats/steps", params={"scope": "preset"})
    assert response.status_code == 422
