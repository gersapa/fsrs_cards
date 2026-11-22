"""SQLite-specific guarantees for the fsrs-full store adapter.

The shared contract suite proves port behavior. These tests cover the
properties SQLite adds: immediate write transactions, atomic daily-slot claims
under concurrency, cursor pagination, portable type round-trips, and
append-only logs.
"""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fsrs_core.domain.card import Card
from fsrs_core.domain.overrides import RetentionSource
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.errors import (
    CardNotFound,
    ConcurrencyConflict,
    DuplicateReview,
    PresetNotFound,
    ValidationError,
)
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.repositories import DailySlotKind
from sqlalchemy import event, insert
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.infrastructure.fsrs_adapter.harness import SqlStoreHarness
from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs

from .conftest import StoreFixture

NOW = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
DAY = StudyDay(NOW.date())
TOMORROW = DAY.add_days(1)


def _expect(exc_type: type[BaseException], fn: Callable[[], object]) -> None:
    with pytest.raises(exc_type):
        fn()


def _preset(user: UserId, *, now: datetime = NOW) -> SchedulingPreset:
    return SchedulingPreset.default(user, now=now)


def _review_card(
    user: UserId,
    preset: SchedulingPreset,
    *,
    due: datetime,
    created_at: datetime = NOW,
) -> Card:
    return Card(
        id=CardId(uuid4()),
        user_id=user,
        preset_id=preset.id,
        state=State.REVIEW,
        step=None,
        stability=10.0,
        difficulty=5.0,
        due=due,
        last_review=due - timedelta(days=10),
        created_at=created_at,
        updated_at=created_at,
        reps=5,
    )


def _log(
    user: UserId,
    preset: SchedulingPreset,
    card: Card,
    *,
    at: datetime = NOW,
    sequence: int = 0,
    study_day: StudyDay | None = None,
    state_before: State = State.NEW,
) -> ReviewLog:
    if state_before is State.NEW:
        step_before: int | None = 0
        stability_before: float | None = None
        difficulty_before: float | None = None
        state_after = State.LEARNING
        step_after: int | None = 1
    else:
        step_before = None
        stability_before = 10.0
        difficulty_before = 5.0
        state_after = State.REVIEW
        step_after = None
    return ReviewLog(
        id=ReviewLogId(uuid4()),
        user_id=user,
        card_id=card.id,
        preset_id=preset.id,
        preset_version=preset.version,
        sequence=sequence,
        parameters_hash=preset.scheduler.parameters_hash,
        rating=Rating.GOOD,
        review_time=at,
        study_day=study_day or StudyDay(at.date()),
        timezone="UTC",
        day_start_hour=4,
        utc_offset_minutes=0,
        elapsed_study_days=0,
        elapsed_engine_days=0,
        effective_desired_retention=0.9,
        retention_source=RetentionSource.PRESET,
        state_before=state_before,
        step_before=step_before,
        stability_before=stability_before,
        difficulty_before=difficulty_before,
        state_after=state_after,
        step_after=step_after,
        stability_after=2.3,
        difficulty_after=5.0,
        scheduled_interval_days=10,
        scheduled_interval_seconds=864000,
        duration_ms=1000,
        created_at=at,
    )


def _seed_user(harness: SqlStoreHarness) -> tuple[UserId, SchedulingPreset]:
    user = harness.new_user()
    preset = _preset(user)
    with harness.uow() as uow:
        uow.presets.add(user, preset)
        uow.commit()
    return user, preset


def test_unit_of_work_starts_an_immediate_transaction(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    statements: list[str] = []

    def capture(
        conn: object,
        cursor: object,
        statement: str,
        parameters: object,
        context: object,
        executemany: object,
    ) -> None:
        statements.append(statement)

    event.listen(store.engine, "before_cursor_execute", capture)
    try:
        user, _preset_row = _seed_user(harness)
        with harness.uow() as uow:
            uow.settings.get(user)
    finally:
        event.remove(store.engine, "before_cursor_execute", capture)

    assert any(statement.strip().upper() == "BEGIN IMMEDIATE" for statement in statements)


def test_write_transaction_holds_the_sqlite_write_lock(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, _preset_row = _seed_user(harness)

    with harness.uow() as uow:
        # Force the transaction to start so BEGIN IMMEDIATE takes the lock.
        assert uow.settings.get(user) is None

        contender = sqlite3.connect(store.path, timeout=0, isolation_level=None)
        try:
            with pytest.raises(sqlite3.OperationalError, match="locked"):
                contender.execute("BEGIN IMMEDIATE")
        finally:
            contender.close()

    released = sqlite3.connect(store.path, timeout=0, isolation_level=None)
    try:
        released.execute("BEGIN IMMEDIATE")
        released.rollback()
    finally:
        released.close()


def test_concurrent_claims_never_exceed_the_daily_limit(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    first = Card.new(user, preset.id, NOW)
    second = Card.new(user, preset.id, NOW + timedelta(seconds=1))
    with harness.uow() as uow:
        uow.cards.add(user, first)
        uow.cards.add(user, second)
        uow.commit()

    barrier = threading.Barrier(2)
    claimed_results: list[bool] = []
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
                    uow.review_logs.add(user, _log(user, preset, card, sequence=0))
                    uow.commit()
                else:
                    uow.rollback()
                claimed_results.append(claimed)
        except BaseException as exc:  # noqa: BLE001 - surfaced by the assertion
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
    assert sorted(claimed_results) == [False, True]
    with harness.uow() as uow:
        assert (
            uow.review_logs.count_new_introduced(
                user,
                preset_id=preset.id,
                study_day=DAY,
            )
            == 1
        )


def test_daily_claims_are_keyed_by_the_stored_study_day(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    card = Card.new(user, preset.id, NOW)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.review_logs.add(
            user,
            _log(user, preset, card, at=NOW, study_day=TOMORROW),
        )
        uow.commit()

    with harness.uow() as uow:
        assert uow.review_logs.claim_daily_slot(
            user,
            preset_id=preset.id,
            kind=DailySlotKind.NEW,
            study_day=DAY,
            limit=1,
        )
        assert not uow.review_logs.claim_daily_slot(
            user,
            preset_id=preset.id,
            kind=DailySlotKind.NEW,
            study_day=TOMORROW,
            limit=1,
        )


def test_card_cursor_pagination_in_both_directions(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    cards = [
        _review_card(user, preset, due=NOW + timedelta(seconds=offset))
        for offset in (0, 1, 2)
    ]
    with harness.uow() as uow:
        for card in cards:
            uow.cards.add(user, card)
        uow.commit()

    with harness.uow() as uow:
        page = uow.cards.list_due_cards(
            user,
            now_utc=NOW + timedelta(seconds=5),
            states=(State.REVIEW,),
            limit=2,
        )
        assert [card.id for card in page] == [cards[0].id, cards[1].id]

        tail = uow.cards.list_due_cards(
            user,
            now_utc=NOW + timedelta(seconds=5),
            states=(State.REVIEW,),
            limit=2,
            after=(page[-1].due, page[-1].id),
        )
        assert [card.id for card in tail] == [cards[2].id]


def test_review_log_cursor_pagination_in_both_directions(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    card = _review_card(user, preset, due=NOW)
    logs = [
        _log(
            user,
            preset,
            card,
            at=NOW + timedelta(minutes=offset),
            sequence=offset,
            state_before=State.REVIEW,
        )
        for offset in (1, 2, 3)
    ]
    with harness.uow() as uow:
        uow.cards.add(user, card)
        for log in logs:
            uow.review_logs.add(user, log)
        uow.commit()

    with harness.uow() as uow:
        ascending = uow.review_logs.list_for_card(
            user, card.id, ascending=True, limit=2
        )
        assert [log.id for log in ascending] == [logs[0].id, logs[1].id]

        ascending_tail = uow.review_logs.list_for_card(
            user,
            card.id,
            ascending=True,
            limit=2,
            after=(ascending[-1].review_time, ascending[-1].id),
        )
        assert [log.id for log in ascending_tail] == [logs[2].id]

        descending = uow.review_logs.list_for_card(
            user, card.id, ascending=False, limit=2
        )
        assert [log.id for log in descending] == [logs[2].id, logs[1].id]

        descending_tail = uow.review_logs.list_for_card(
            user,
            card.id,
            ascending=False,
            limit=2,
            after=(descending[-1].review_time, descending[-1].id),
        )
        assert [log.id for log in descending_tail] == [logs[0].id]

        user_page = uow.review_logs.list_for_user(user, limit=2)
        assert [log.id for log in user_page] == [logs[0].id, logs[1].id]
        user_tail = uow.review_logs.list_for_user(
            user,
            after=(user_page[-1].review_time, user_page[-1].id),
        )
        assert [log.id for log in user_tail] == [logs[2].id]


def test_review_log_ordering_breaks_timestamp_ties_by_sequence(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    """One card, three reviews at the same instant: sequence defines the order."""

    user, preset = _seed_user(harness)
    card = _review_card(user, preset, due=NOW)
    logs = [
        _log(
            user,
            preset,
            card,
            at=NOW,
            sequence=sequence,
            state_before=State.REVIEW,
        )
        for sequence in (0, 1, 2)
    ]
    with harness.uow() as uow:
        uow.cards.add(user, card)
        for log in logs:
            uow.review_logs.add(user, log)
        uow.commit()

    with harness.uow() as uow:
        ascending = uow.review_logs.list_for_card(user, card.id)
        assert [log.sequence for log in ascending] == [0, 1, 2]

        page = uow.review_logs.list_for_card(user, card.id, limit=2)
        assert [log.sequence for log in page] == [0, 1]
        tail = uow.review_logs.list_for_card(
            user,
            card.id,
            after=(page[-1].review_time, page[-1].id),
        )
        assert [log.sequence for log in tail] == [2]

        descending = uow.review_logs.list_for_card(
            user, card.id, ascending=False, limit=2
        )
        assert [log.sequence for log in descending] == [2, 1]
        descending_tail = uow.review_logs.list_for_card(
            user,
            card.id,
            ascending=False,
            after=(descending[-1].review_time, descending[-1].id),
        )
        assert [log.sequence for log in descending_tail] == [0]

        user_page = uow.review_logs.list_for_user(user, limit=2)
        assert [log.sequence for log in user_page] == [0, 1]
        user_tail = uow.review_logs.list_for_user(
            user,
            after=(user_page[-1].review_time, user_page[-1].id),
        )
        assert [log.sequence for log in user_tail] == [2]


def test_review_log_user_cursor_is_stable_across_cards_at_one_instant(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    """Cross-card ties fall back to the log id, and no row is skipped or repeated."""

    user, preset = _seed_user(harness)
    first_card = _review_card(user, preset, due=NOW)
    second_card = _review_card(user, preset, due=NOW)
    logs = [
        _log(user, preset, first_card, at=NOW, sequence=0, state_before=State.REVIEW),
        _log(user, preset, first_card, at=NOW, sequence=1, state_before=State.REVIEW),
        _log(user, preset, second_card, at=NOW, sequence=0, state_before=State.REVIEW),
    ]
    with harness.uow() as uow:
        uow.cards.add(user, first_card)
        uow.cards.add(user, second_card)
        for log in logs:
            uow.review_logs.add(user, log)
        uow.commit()

    with harness.uow() as uow:
        expected = [log.id for log in uow.review_logs.list_for_user(user)]
        pages: list[ReviewLogId] = []
        cursor: tuple[datetime, ReviewLogId] | None = None
        while True:
            page = uow.review_logs.list_for_user(user, limit=1, after=cursor)
            if not page:
                break
            pages.extend(log.id for log in page)
            cursor = (page[-1].review_time, page[-1].id)
        assert pages == expected
        assert len(pages) == len(logs)


def test_uuid_datetime_and_json_round_trip(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user = harness.new_user()
    base = _preset(user)
    preset = replace(
        base,
        scheduler=replace(
            base.scheduler,
            learning_steps=(timedelta(seconds=45), timedelta(minutes=7)),
            relearning_steps=(timedelta(seconds=90),),
        ),
    )
    with harness.uow() as uow:
        uow.presets.add(user, preset)
        uow.commit()

    with harness.uow() as uow:
        loaded_preset = uow.presets.get(user, preset.id)
        assert loaded_preset == preset

    # An aware non-UTC input is normalized to the same instant.
    offset = timezone(timedelta(hours=5, minutes=30))
    card = replace(
        Card.new(user, preset.id, NOW),
        due=NOW.astimezone(offset) + timedelta(microseconds=123456),
        retention_override=0.85,
    )
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.commit()

    with harness.uow() as uow:
        loaded_card = uow.cards.get(user, card.id)
        assert loaded_card == card
        assert loaded_card is not None
        assert loaded_card.due.tzinfo is not None
        assert loaded_card.due.utcoffset() == timedelta(0)

        settings = UserSettings(
            user_id=user,
            timezone="Europe/Berlin",
            day_start_hour=3,
            default_preset_id=preset.id,
        )
        saved = uow.settings.save(settings, expected_version=0)
        assert saved.version == 1
        uow.commit()

    with harness.uow() as uow:
        assert uow.settings.get(user) == replace(settings, version=1)


def test_review_logs_are_append_only_and_duplicate_ids_rejected(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    card = Card.new(user, preset.id, NOW)
    log = _log(user, preset, card)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.review_logs.add(user, log)
        uow.commit()

    with harness.uow() as uow:
        assert uow.review_logs.get(user, log.id) == log
        _expect(DuplicateReview, lambda: uow.review_logs.add(user, log))
        uow.rollback()


def test_missing_rows_and_version_conflicts_are_distinct(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)

    with harness.uow() as uow:
        _expect(
            CardNotFound,
            lambda: uow.cards.save(
                user,
                Card.new(user, preset.id, NOW),
                expected_version=0,
            ),
        )
        _expect(
            PresetNotFound,
            lambda: uow.presets.save(
                user,
                _preset(user, now=NOW + timedelta(minutes=1)),
                expected_version=0,
            ),
        )
        _expect(
            ConcurrencyConflict,
            lambda: uow.settings.save(
                UserSettings(user_id=user, timezone="UTC"),
                expected_version=3,
            ),
        )
        uow.rollback()

    card = Card.new(user, preset.id, NOW)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.commit()

    with harness.uow() as uow:
        _expect(
            ConcurrencyConflict,
            lambda: uow.cards.save(user, card, expected_version=7),
        )
        _expect(
            ConcurrencyConflict,
            lambda: uow.presets.save(user, preset, expected_version=7),
        )
        uow.rollback()


def test_empty_in_lists_return_no_rows(store: StoreFixture, harness: SqlStoreHarness) -> None:
    user, preset = _seed_user(harness)
    card = _review_card(user, preset, due=NOW)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.review_logs.add(user, _log(user, preset, card, state_before=State.REVIEW))
        uow.commit()

    with harness.uow() as uow:
        assert uow.review_logs.list_for_user(user, preset_ids=()) == ()
        assert uow.review_logs.list_for_user(user, states_before=()) == ()
        assert (
            uow.cards.list_due_cards(
                user,
                now_utc=NOW,
                states=(),
                limit=10,
            )
            == ()
        )
        assert uow.cards.count_due_cards(user, now_utc=NOW, states=()) == 0
        assert (
            uow.review_logs.retention_counts(
                user,
                preset_ids=(),
                from_day=DAY,
                to_day=DAY,
            ).total
            == 0
        )


def test_interval_histogram_validates_edges(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, _preset_row = _seed_user(harness)
    with harness.uow() as uow:
        _expect(
            ValidationError,
            lambda: uow.review_logs.interval_histogram(
                user,
                from_day=DAY,
                to_day=DAY,
                edges_days=(),
            ),
        )
        _expect(
            ValidationError,
            lambda: uow.review_logs.interval_histogram(
                user,
                from_day=DAY,
                to_day=DAY,
                edges_days=(5, 1),
            ),
        )
        uow.rollback()


def test_cross_user_preset_and_default_preset_are_rejected(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    other = harness.new_user()
    with harness.uow() as uow:
        _expect(
            PresetNotFound,
            lambda: uow.cards.add(other, Card.new(other, preset.id, NOW)),
        )
        _expect(
            PresetNotFound,
            lambda: uow.settings.save(
                UserSettings(
                    user_id=other,
                    timezone="UTC",
                    default_preset_id=preset.id,
                ),
                expected_version=0,
            ),
        )
        uow.rollback()


def test_preset_delete_releases_after_cards_are_removed(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user = harness.new_user()
    preset = _preset(user)
    card = Card.new(user, preset.id, NOW)
    with harness.uow() as uow:
        uow.presets.add(user, preset)
        uow.cards.add(user, card)
        uow.commit()

    with harness.uow() as uow:
        uow.cards.delete(user, card.id, expected_version=0)
        uow.presets.delete(user, preset.id, expected_version=0)
        uow.commit()

    with harness.uow() as uow:
        assert uow.presets.get(user, preset.id) is None
        assert uow.cards.get(user, card.id) is None


def test_raw_duplicate_log_insert_fails_at_the_database(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    card = Card.new(user, preset.id, NOW)
    log = _log(user, preset, card)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.review_logs.add(user, log)
        uow.commit()

    from fsrs_cards_api.infrastructure.fsrs_adapter.mappers import (
        review_log_to_values,
    )

    with pytest.raises(IntegrityError):
        with store.session_factory() as session:
            session.execute(insert(review_logs).values(**review_log_to_values(log)))
            session.commit()


def test_user_scoping_is_enforced_on_reads(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user, preset = _seed_user(harness)
    other = harness.new_user()
    card = Card.new(user, preset.id, NOW)
    log = _log(user, preset, card)
    with harness.uow() as uow:
        uow.cards.add(user, card)
        uow.review_logs.add(user, log)
        uow.commit()

    with harness.uow() as uow:
        assert uow.cards.get(other, card.id) is None
        assert uow.review_logs.get(other, log.id) is None
        assert uow.presets.list_for_user(other) == ()
        assert uow.cards.list_new_cards(other, limit=10) == ()
        assert uow.review_logs.list_for_card(other, card.id) == ()
        assert uow.review_logs.list_for_user(other) == ()
        assert uow.settings.get(other) is None


def test_user_settings_optimistic_locking(
    store: StoreFixture,
    harness: SqlStoreHarness,
) -> None:
    user = harness.new_user()
    settings = UserSettings(user_id=user, timezone="UTC")
    with harness.uow() as uow:
        first = uow.settings.save(settings, expected_version=0)
        assert first.version == 1
        uow.commit()

    with harness.uow() as uow:
        second = uow.settings.save(
            replace(settings, day_start_hour=2),
            expected_version=1,
        )
        assert second.version == 2
        uow.commit()

    with harness.uow() as uow:
        _expect(
            ConcurrencyConflict,
            lambda: uow.settings.save(settings, expected_version=1),
        )
        uow.rollback()
