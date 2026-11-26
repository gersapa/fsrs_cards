"""PostgreSQL store contract, concurrency, and auth smoke tests."""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from fsrs_core.domain.card import Card
from fsrs_core.domain.overrides import RetentionSource
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.ids import ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.repositories import DailySlotKind
from fsrs_core.testing.contracts import run_store_contract
from sqlalchemy import insert, text

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.fsrs_adapter.harness import SqlStoreHarness
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token

from .conftest import PgStore

NOW = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
DAY = StudyDay(NOW.date())


def _log(user, preset, card, *, sequence: int = 0) -> ReviewLog:
    return ReviewLog(
        id=ReviewLogId(uuid4()),
        user_id=user,
        card_id=card.id,
        preset_id=preset.id,
        preset_version=preset.version,
        sequence=sequence,
        parameters_hash=preset.scheduler.parameters_hash,
        rating=Rating.GOOD,
        review_time=NOW,
        study_day=DAY,
        timezone="UTC",
        day_start_hour=4,
        utc_offset_minutes=0,
        elapsed_study_days=0,
        elapsed_engine_days=0,
        effective_desired_retention=0.9,
        retention_source=RetentionSource.PRESET,
        state_before=State.NEW,
        step_before=0,
        stability_before=None,
        difficulty_before=None,
        state_after=State.LEARNING,
        step_after=1,
        stability_after=2.3,
        difficulty_after=5.0,
        scheduled_interval_days=0,
        scheduled_interval_seconds=600,
        duration_ms=None,
        created_at=NOW,
    )


def test_store_contract_on_postgres(pg_store: PgStore) -> None:
    run_store_contract(SqlStoreHarness(pg_store.session_factory))


def test_schema_version_on_postgres(pg_store: PgStore) -> None:
    with pg_store.engine.connect() as connection:
        version = connection.execute(
            text("SELECT schema_version FROM library_meta")
        ).scalar_one()
        tables = {
            row[0]
            for row in connection.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = current_schema()"
                )
            )
        }
    assert version == EXPECTED_SCHEMA_VERSION
    assert {"cards", "review_logs", "review_sessions", "api_tokens"} <= tables


def test_concurrent_claims_on_postgres(pg_store: PgStore) -> None:
    harness = SqlStoreHarness(pg_store.session_factory)
    harness.reset()
    user = harness.new_user()
    preset = SchedulingPreset.default(user, now=NOW)
    first = Card.new(user, preset.id, NOW)
    second = Card.new(user, preset.id, NOW + timedelta(seconds=1))
    with harness.uow() as uow:
        uow.presets.add(user, preset)
        uow.settings.save(UserSettings(user_id=user, timezone="UTC"), expected_version=0)
        uow.cards.add(user, first)
        uow.cards.add(user, second)
        uow.commit()

    barrier = threading.Barrier(2)
    results: list[bool] = []
    errors: list[BaseException] = []

    def worker(card: Card) -> None:
        try:
            barrier.wait(timeout=10)
            with harness.uow() as uow:
                claimed = uow.review_logs.claim_daily_slot(
                    user,
                    preset_id=preset.id,
                    kind=DailySlotKind.NEW,
                    study_day=DAY,
                    limit=1,
                )
                if claimed:
                    uow.review_logs.add(user, _log(user, preset, card))
                    uow.commit()
                else:
                    uow.rollback()
                results.append(claimed)
        except BaseException as exc:  # noqa: BLE001 - asserted below
            errors.append(exc)

    threads = [
        threading.Thread(target=worker, args=(first,)),
        threading.Thread(target=worker, args=(second,)),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert not errors, errors
    assert sorted(results) == [False, True]
    with harness.uow() as uow:
        assert (
            uow.review_logs.count_new_introduced(
                user,
                preset_id=preset.id,
                study_day=DAY,
            )
            == 1
        )


def test_bearer_auth_on_postgres(pg_store: PgStore) -> None:
    context = create_app_context(
        database_url=pg_store.url,
        environment="test",
        auth_mode="bearer",
    )
    user_id = UserId(uuid4())
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=user_id,
                display_name="PG user",
                is_local=False,
                created_at=datetime.now(UTC),
                updated_at=datetime.now(UTC),
            )
        )
        _token_id, token = create_api_token(
            session,
            user_id,
            label="pg",
            now=datetime.now(UTC),
        )
        session.commit()
    client = TestClient(create_app(context), raise_server_exceptions=False)
    try:
        assert client.get("/v1/decks").status_code == 401
        response = client.get(
            "/v1/decks",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert response.status_code == 200
        assert len(response.json()) == 1
    finally:
        context.dispose()


def test_backups_are_unsupported_on_postgres(pg_store: PgStore) -> None:
    context = create_app_context(
        database_url=pg_store.url,
        environment="test",
    )
    client = TestClient(create_app(context), raise_server_exceptions=False)
    try:
        listing = client.get("/v1/maintenance/backups")
        assert listing.status_code == 200
        assert listing.json()["supported"] is False
        assert listing.json()["backups"] == []

        created = client.post(
            "/v1/maintenance/backups",
            json={"reason": "manual"},
        )
        assert created.status_code == 409
        assert created.json()["error"]["code"] == "backup_unsupported"
    finally:
        context.dispose()
