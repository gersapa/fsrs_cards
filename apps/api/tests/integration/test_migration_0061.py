"""Migration 0061: create, backfill, and drop the statistics projection."""

from __future__ import annotations

import sqlite3
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.infrastructure.statistics.repository import (
    SqlStatisticsRepository,
)
from fsrs_cards_api.modules.statistics.models import group_logs_into_buckets
from tests.support import alembic_config, sqlite_url, upgrade

PREVIOUS = "0060_local_profile_unique"


def _seed(tmp_path: Path) -> str:
    url = sqlite_url(tmp_path / "library.sqlite")
    upgrade(url)
    context = create_app_context(database_url=url, environment="test")
    try:
        client = TestClient(create_app(context))
        deck = client.get("/v1/decks").json()[0]
        created = client.post(
            "/v1/notes",
            json={
                "note_type": "basic",
                "deck_id": deck["deck_id"],
                "fields": {"front": "Backfill", "back": "Answer"},
                "priority": 3,
            },
        )
        assert created.status_code == 201, created.text
        card_id = UUID(created.json()["cards"][0]["card_id"])
        started = client.post(
            "/v1/sessions",
            json={"settings": {"randomization_mode": "off"}, "seed": 7},
        )
        assert started.status_code == 201, started.text
        reviewed = client.post(
            "/v1/reviews",
            json={
                "session_id": started.json()["session"]["session_id"],
                "card_id": str(card_id),
                "rating": 1,
                "review_log_id": str(uuid4()),
                "duration_ms": 4000,
            },
        )
        assert reviewed.status_code == 200, reviewed.text

        user = context.local_profile_id()
        today = date.today()
        with context.session_factory() as session:
            preset_id = session.execute(
                select(cards.c.preset_id).where(cards.c.card_id == card_id)
            ).scalar_one()
            for index, (offset, hour, rating, state, elapsed) in enumerate(
                (
                    (1, 6, 3, 2, 1),
                    (2, 18, 2, 3, 21),
                    (30, 9, 4, 2, 40),
                )
            ):
                review_time = datetime.combine(
                    today - timedelta(days=offset),
                    datetime.min.time(),
                    tzinfo=UTC,
                ) + timedelta(hours=hour)
                session.execute(
                    insert(review_logs).values(
                        log_id=uuid4(),
                        user_id=user,
                        card_id=card_id,
                        preset_id=preset_id,
                        preset_version=0,
                        sequence=100 + index,
                        parameters_hash="0" * 64,
                        rating=rating,
                        review_time=review_time,
                        study_day=today - timedelta(days=offset),
                        timezone="UTC",
                        day_start_hour=4,
                        utc_offset_minutes=0,
                        elapsed_study_days=elapsed,
                        elapsed_engine_days=elapsed,
                        effective_desired_retention=0.9,
                        retention_source=2,
                        state_before=state,
                        step_before=None,
                        stability_before=None,
                        difficulty_before=None,
                        state_after=2,
                        step_after=None,
                        stability_after=1.0,
                        difficulty_after=5.0,
                        scheduled_interval_days=1,
                        scheduled_interval_seconds=86400,
                        duration_ms=1000,
                        created_at=review_time,
                    )
                )
            session.commit()
    finally:
        context.dispose()
    return url


def test_migration_0061_backfills_and_downgrades(tmp_path: Path) -> None:
    url = _seed(tmp_path)
    config = alembic_config(url)

    # Rewind over the projection and run the upgrade again to force the backfill.
    command.downgrade(config, PREVIOUS)
    with sqlite3.connect(tmp_path / "library.sqlite") as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 58
        assert "statistics_review_buckets" not in {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }

    command.upgrade(config, "head")

    with sqlite3.connect(tmp_path / "library.sqlite") as connection:
        # Head is 0062, so the upgrade also applies the rule-version column.
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 60
        columns = {
            row[1]
            for row in connection.execute(
                "pragma table_info(statistics_review_buckets)"
            )
        }
        assert {
            "user_id",
            "study_day",
            "local_hour",
            "rating",
            "state_before",
            "elapsed_bucket",
            "review_count",
            "duration_ms_sum",
        } <= columns
        assert connection.execute(
            "select count(*) from statistics_review_buckets"
        ).fetchone()[0] > 0

    context = create_app_context(database_url=url, environment="test")
    try:
        repository = SqlStatisticsRepository(context.session_factory)
        user = context.local_profile_id()
        raw = group_logs_into_buckets(repository.list_review_logs(user))
        projection = repository.list_review_buckets(user)
        assert projection == raw
        assert sum(bucket.count for bucket in projection) == 4
    finally:
        context.dispose()
