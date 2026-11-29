"""Projection output must equal the raw review-log path exactly.

Covers normal reviews, again grades, undo, soft delete, import/restore, and a
permanent purge. Where the projection is used, the same request is re-run with
the projection disabled and the two responses are compared.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.infrastructure.import_export.library import (
    export_library,
    import_library,
)
from fsrs_cards_api.infrastructure.statistics.projections import (
    rebuild_user as rebuild_statistics_projections,
)
from fsrs_cards_api.infrastructure.statistics.repository import (
    SqlStatisticsRepository,
)
from fsrs_cards_api.modules.statistics.models import (
    GraphicsStatsOptions,
    group_logs_into_buckets,
)
from tests.support import sqlite_url, upgrade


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
    duration_ms: int = 1000,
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


def _latest_log_id(context: AppContext, card_id: str) -> UUID:
    with context.session_factory() as session:
        return session.execute(
            select(review_logs.c.log_id)
            .where(review_logs.c.card_id == UUID(card_id))
            .order_by(review_logs.c.sequence)
        ).scalars().all()[-1]


def _preset_id(context: AppContext, card_id: str) -> UUID:
    with context.session_factory() as session:
        return session.execute(
            select(cards.c.preset_id).where(cards.c.card_id == UUID(card_id))
        ).scalar_one()


def _insert_synthetic_history(
    context: AppContext,
    *,
    card_id: str,
    today: date,
) -> None:
    user = context.local_profile_id()
    preset_id = _preset_id(context, card_id)
    rows = [
        # day offset, hour, offset minutes, rating, state, elapsed, duration
        (0, 2, -300, 1, 2, 0, None),
        (0, 9, 0, 2, 2, 1, 2500),
        (0, 14, 330, 3, 2, 20, 900),
        (0, 23, 0, 4, 2, 21, 0),
        (1, 5, 0, 3, 1, 0, 1500),
        (1, 11, -120, 1, 0, 0, None),
        (2, 18, 120, 2, 3, 5, 4000),
        (30, 7, 0, 4, 2, 40, 7000),
        (400, 8, 0, 1, 2, 21, 2000),
    ]
    with context.session_factory() as session:
        for index, (
            day_offset,
            hour,
            offset,
            rating,
            state_before,
            elapsed,
            duration,
        ) in enumerate(rows):
            review_time = datetime.combine(
                today - timedelta(days=day_offset),
                datetime.min.time(),
                tzinfo=UTC,
            ) + timedelta(hours=hour)
            study_day = today - timedelta(days=day_offset)
            session.execute(
                insert(review_logs).values(
                    log_id=uuid4(),
                    user_id=user,
                    card_id=UUID(card_id),
                    preset_id=preset_id,
                    preset_version=0,
                    sequence=100 + index,
                    parameters_hash="0" * 64,
                    rating=rating,
                    review_time=review_time,
                    study_day=study_day,
                    timezone="UTC",
                    day_start_hour=4,
                    utc_offset_minutes=offset,
                    elapsed_study_days=elapsed,
                    elapsed_engine_days=elapsed,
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
                    duration_ms=duration,
                    created_at=review_time,
                )
            )
        session.commit()


def _assert_buckets_match(context: AppContext, user: object) -> None:
    repository = SqlStatisticsRepository(context.session_factory)
    raw = group_logs_into_buckets(
        repository.list_review_logs(user)  # type: ignore[arg-type]
    )
    projection = repository.list_review_buckets(user)  # type: ignore[arg-type]
    assert projection == raw


def _assert_effective_buckets_match(context: AppContext, user: object) -> None:
    """The read-time projection (minus binned history) equals the raw path."""
    repository = SqlStatisticsRepository(context.session_factory)
    raw = group_logs_into_buckets(
        repository.list_review_logs(user)  # type: ignore[arg-type]
    )
    effective = context.statistics_service._unscoped_buckets(
        user, None  # type: ignore[arg-type]
    )
    assert effective == raw


def _dump(*models: object) -> list[dict]:
    output: list[dict] = []
    for model in models:
        data = model.model_dump()  # type: ignore[attr-defined]
        data.pop("generated_at", None)
        # Card-derived and wall-clock dependent; both calls keep this path.
        data.pop("card_retrievability", None)
        output.append(data)
    return output


class _RawStatisticsRepository:
    """Route an unscoped read through the raw active-log path.

    ``list_review_buckets`` groups the active join instead of reading the
    projection, and there is no deleted history to subtract. Comparing the
    normal service against this wrapper is the exactness check.
    """

    def __init__(self, inner: SqlStatisticsRepository) -> None:
        self._inner = inner

    def projection_is_current(self, user_id: object) -> bool:
        return True

    def list_review_logs(
        self,
        user_id: object,
        card_ids: object = None,
        *,
        since_day: date | None = None,
    ) -> object:
        return self._inner.list_review_logs(
            user_id, card_ids, since_day=since_day  # type: ignore[arg-type]
        )

    def list_review_logs_for_notes(
        self,
        user_id: object,
        note_ids: object,
        *,
        since_day: date | None = None,
    ) -> object:
        return self._inner.list_review_logs_for_notes(
            user_id, note_ids, since_day=since_day  # type: ignore[arg-type]
        )

    def list_review_buckets(
        self,
        user_id: object,
        *,
        since_day: date | None = None,
        until_day: date | None = None,
    ) -> object:
        return group_logs_into_buckets(
            self._inner.list_review_logs(
                user_id, since_day=since_day  # type: ignore[arg-type]
            )
        )

    def list_deleted_review_buckets(
        self,
        user_id: object,
        *,
        since_day: date | None = None,
    ) -> tuple[object, ...]:
        return ()

    def list_deleted_review_logs(
        self,
        user_id: object,
        *,
        since_day: date | None = None,
    ) -> tuple[object, ...]:
        return ()


def _assert_service_output_matches(
    context: AppContext,
    user: object,
) -> None:
    service = context.statistics_service
    original = service._repository
    projection_report = service.report(user, GraphicsStatsOptions())  # type: ignore[arg-type]
    service._overview_cache.clear()
    projection_overview = service.overview(user)  # type: ignore[arg-type]
    service._repository = _RawStatisticsRepository(original)  # type: ignore[assignment]
    try:
        service._overview_cache.clear()
        raw_report = service.report(user, GraphicsStatsOptions())  # type: ignore[arg-type]
        service._overview_cache.clear()
        raw_overview = service.overview(user)  # type: ignore[arg-type]
    finally:
        service._repository = original
        service._overview_cache.clear()
    _assert_mapping_equal(_dump(projection_report)[0], _dump(raw_report)[0])
    _assert_mapping_equal(_dump(projection_overview)[0], _dump(raw_overview)[0])


def _assert_mapping_equal(projection: dict, raw: dict) -> None:
    if projection == raw:
        return
    diff = {
        key: (projection.get(key), raw.get(key))
        for key in set(projection) | set(raw)
        if projection.get(key) != raw.get(key)
    }
    raise AssertionError(diff)


def test_projection_matches_raw_after_reviews_and_backfill(
    client: TestClient,
    context: AppContext,
) -> None:
    first = _create_basic(client, "Alpha")
    second = _create_basic(client, "Beta")
    _review(client, first["cards"][0]["card_id"], rating=1, duration_ms=0)
    _review(client, second["cards"][0]["card_id"], rating=3, duration_ms=6000)
    user = context.local_profile_id()

    # Append maintenance alone already matches the raw log.
    _assert_buckets_match(context, user)
    _assert_service_output_matches(context, user)

    # A rebuild (the import/purge path) must reproduce the same exact rows.
    today = date.fromisoformat(client.get("/v1/stats/overview").json()["today"])
    _insert_synthetic_history(
        context,
        card_id=first["cards"][0]["card_id"],
        today=today,
    )
    with context.session_factory() as session:
        rebuild_statistics_projections(session, user)
        session.commit()

    _assert_buckets_match(context, user)
    _assert_service_output_matches(context, user)

    all_time = client.get(
        "/v1/stats/overview", params={"all_time": "true"}
    ).json()
    history = client.get(
        "/v1/stats/graphics", params={"history": "all", "reviews_window": "all"}
    ).json()
    assert all_time["total_time_ms"] > 0
    assert history["reviews"]["total_reviews"] > 0


def test_projection_matches_raw_after_undo(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Undo me")
    card_id = note["cards"][0]["card_id"]
    _review(client, card_id, duration_ms=5000)
    user = context.local_profile_id()
    _assert_buckets_match(context, user)

    log_id = _latest_log_id(context, card_id)
    context.review_service.undo(user, log_id)

    repository = SqlStatisticsRepository(context.session_factory)
    assert repository.list_review_buckets(user) == ()
    assert repository.list_review_logs(user) == ()


def test_projection_matches_raw_after_permanent_purge(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Purge me")
    _review(client, note["cards"][0]["card_id"], duration_ms=5000)
    user = context.local_profile_id()

    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204
    purged = client.post(
        "/v1/recycle-bin/notes/purge",
        json={"note_ids": [note["note_id"]]},
    )
    assert purged.status_code == 200, purged.text
    assert purged.json()["review_logs_deleted"] == 1

    repository = SqlStatisticsRepository(context.session_factory)
    assert repository.list_review_buckets(user) == ()
    assert repository.list_review_logs(user) == ()


def test_soft_deleted_history_is_subtracted_from_the_projection(
    client: TestClient,
    context: AppContext,
) -> None:
    first = _create_basic(client, "Keep")
    second = _create_basic(client, "Bin")
    _review(client, first["cards"][0]["card_id"], duration_ms=1000)
    _review(client, second["cards"][0]["card_id"], duration_ms=2000)

    user = context.local_profile_id()
    repository = SqlStatisticsRepository(context.session_factory)
    # The projection still counts both logs; the deleted read supplies the
    # exact complement to subtract at read time.
    assert sum(bucket.count for bucket in repository.list_review_buckets(user)) == 2
    assert client.delete(f"/v1/notes/{second['note_id']}").status_code == 204
    deleted = repository.list_deleted_review_logs(user)
    assert len(deleted) == 1
    assert deleted[0].card_id == UUID(second["cards"][0]["card_id"])
    assert repository.list_deleted_review_buckets(user) == (
        group_logs_into_buckets(deleted)
    )

    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)
    report = client.get("/v1/stats/overview").json()
    assert report["studied_cards"] == 1
    assert report["studied_time_ms"] == 1000

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [second["note_id"]]},
    )
    assert restored.status_code == 200, restored.text
    assert repository.list_deleted_review_logs(user) == ()
    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)
    assert client.get("/v1/stats/overview").json()["studied_cards"] == 2


def test_note_type_change_keeps_history_in_collection_statistics(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Convert me")
    old_card_id = note["cards"][0]["card_id"]
    _review(client, old_card_id, duration_ms=1500)

    changed = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"note_type": "basic_optional_reversed"},
    )
    assert changed.status_code == 200, changed.text
    new_card_id = changed.json()["cards"][0]["card_id"]
    assert new_card_id == old_card_id

    user = context.local_profile_id()
    repository = SqlStatisticsRepository(context.session_factory)
    # The matched card is rebound to the target template, so its log stays.
    assert [log.card_id for log in repository.list_review_logs(user)] == [
        UUID(old_card_id)
    ]
    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)

    overview = client.get("/v1/stats/overview").json()
    assert overview["studied_cards"] == 1
    assert overview["studied_time_ms"] == 1500

    # Deck scope resolves history through the note, not the current card id.
    deck_id = client.get("/v1/decks").json()[0]["deck_id"]
    scoped = client.get(
        "/v1/stats/graphics",
        params={"deck_id": deck_id},
    ).json()
    assert scoped["today_stats"]["total"] == 1
    assert scoped["today_stats"]["time_ms"] == 1500


def test_deleted_content_without_history_uses_the_projection_path(
    client: TestClient,
    context: AppContext,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    kept = _create_basic(client, "Kept")
    binned = _create_basic(client, "Unreviewed bin")
    _review(client, kept["cards"][0]["card_id"], duration_ms=1500)
    assert client.delete(f"/v1/notes/{binned['note_id']}").status_code == 204

    user = context.local_profile_id()
    repository = SqlStatisticsRepository(context.session_factory)
    # Deleted content that was never reviewed must not force the raw path.
    assert repository.list_deleted_review_logs(user) == ()

    service = context.statistics_service
    projection_report = service.report(user, GraphicsStatsOptions())  # type: ignore[arg-type]
    service._overview_cache.clear()
    projection_overview = service.overview(user)  # type: ignore[arg-type]

    def _fail(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("the raw-log path was used")

    monkeypatch.setattr(service._repository, "list_review_logs", _fail)
    service._overview_cache.clear()
    patched_report = service.report(user, GraphicsStatsOptions())  # type: ignore[arg-type]
    service._overview_cache.clear()
    patched_overview = service.overview(user)  # type: ignore[arg-type]
    _assert_mapping_equal(_dump(projection_report)[0], _dump(patched_report)[0])
    _assert_mapping_equal(_dump(projection_overview)[0], _dump(patched_overview)[0])


def test_projection_matches_raw_after_delete_and_restore(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Round trip")
    _review(client, note["cards"][0]["card_id"], duration_ms=2500)
    user = context.local_profile_id()

    assert client.delete(f"/v1/notes/{note['note_id']}").status_code == 204
    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)

    restored = client.post(
        "/v1/recycle-bin/notes/restore",
        json={"note_ids": [note["note_id"]]},
    )
    assert restored.status_code == 200, restored.text
    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)


def test_projection_matches_raw_after_deleted_content_is_purged(
    client: TestClient,
    context: AppContext,
) -> None:
    kept = _create_basic(client, "Kept after purge")
    binned = _create_basic(client, "Purged")
    _review(client, kept["cards"][0]["card_id"], duration_ms=1000)
    _review(client, binned["cards"][0]["card_id"], duration_ms=4000)
    user = context.local_profile_id()

    assert client.delete(f"/v1/notes/{binned['note_id']}").status_code == 204
    purged = client.post(
        "/v1/recycle-bin/notes/purge",
        json={"note_ids": [binned["note_id"]]},
    )
    assert purged.status_code == 200, purged.text
    assert purged.json()["review_logs_deleted"] == 1

    repository = SqlStatisticsRepository(context.session_factory)
    assert repository.list_deleted_review_logs(user) == ()
    _assert_effective_buckets_match(context, user)
    _assert_service_output_matches(context, user)
    report = client.get("/v1/stats/overview").json()
    assert report["studied_cards"] == 1
    assert report["studied_time_ms"] == 1000


def test_stale_rule_version_uses_raw_history_until_rebuilt(
    client: TestClient,
    context: AppContext,
) -> None:
    note = _create_basic(client, "Rule version")
    _review(client, note["cards"][0]["card_id"], duration_ms=1500)
    user = context.local_profile_id()
    with context.session_factory() as session:
        session.execute(
            update(users)
            .where(users.c.user_id == user)
            .values(statistics_rule_version=0)
        )
        session.commit()

    repository = SqlStatisticsRepository(context.session_factory)
    assert repository.projection_is_current(user) is False
    _assert_effective_buckets_match(context, user)

    with context.session_factory() as session:
        rebuild_statistics_projections(session, user)
        session.commit()
    assert repository.projection_is_current(user) is True
    _assert_buckets_match(context, user)


def test_projection_rebuilt_after_import_restore(tmp_path) -> None:
    source_url = sqlite_url(tmp_path / "source.sqlite")
    upgrade(source_url)
    source = create_app_context(database_url=source_url, environment="test")
    try:
        source_user = source.local_profile_id()
        source_client = TestClient(create_app(source))
        note = _create_basic(source_client, "Exported")
        _review(
            source_client,
            note["cards"][0]["card_id"],
            rating=1,
            duration_ms=3000,
        )
        with source.session_factory() as session:
            payload = export_library(session, source_user)
        assert payload["review_logs"]
    finally:
        source.dispose()

    target_url = sqlite_url(tmp_path / "target.sqlite")
    upgrade(target_url)
    target = create_app_context(database_url=target_url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        with target.session_factory() as session:
            counts = import_library(session, target_user, payload)
            session.commit()
        assert counts["review_logs"] == 1
        _assert_buckets_match(target, target_user)
        assert (
            sum(
                bucket.count
                for bucket in SqlStatisticsRepository(
                    target.session_factory
                ).list_review_buckets(target_user)
            )
            == 1
        )
    finally:
        target.dispose()
