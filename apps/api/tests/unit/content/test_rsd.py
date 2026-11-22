"""RSD core: condition validation, target day, engine parity, and cache bounds."""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.adapters.fsrs.engine import RustFsrsEngine
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.kernel.ids import UserId
from fsrs_core.kernel.study_calendar import StudyCalendar

from fsrs_cards_api.modules.content.errors import InvalidSearch
from fsrs_cards_api.modules.content.rsd import (
    RsdCache,
    RsdCondition,
    RsdInput,
    resolve_rsd_values,
    target_instant,
)

USER = UserId(UUID("00000000-0000-4000-8000-000000000001"))
PRESET_ID = UUID("00000000-0000-4000-8000-0000000000aa")
NOW = datetime(2026, 11, 21, 14, 30, tzinfo=UTC)
CALENDAR = StudyCalendar.from_timezone("UTC", day_start_hour=0)


def card(uid: int) -> UUID:
    return UUID(f"00000000-0000-4000-8000-{uid:012d}")


def input_for(
    uid: int,
    *,
    stability: float | None = 10.0,
    last_review: datetime | None = NOW - timedelta(days=5),
    preset_id: UUID = PRESET_ID,
) -> RsdInput:
    return RsdInput(
        card_id=card(uid),
        preset_id=preset_id,
        stability=stability,
        last_review=last_review,
        retention_override=None,
    )


def default_preset() -> SchedulingPreset:
    return SchedulingPreset.default(USER, now=NOW, preset_id=PRESET_ID)


# -- condition --------------------------------------------------------------


def test_condition_requires_at_least_one_bound() -> None:
    with pytest.raises(InvalidSearch):
        RsdCondition(target_day=date(2026, 12, 1))


@pytest.mark.parametrize("bound", [-0.01, 1.01])
def test_condition_rejects_out_of_range_bounds(bound: float) -> None:
    with pytest.raises(InvalidSearch):
        RsdCondition(target_day=date(2026, 12, 1), min_fraction=bound)


def test_condition_rejects_inverted_bounds() -> None:
    with pytest.raises(InvalidSearch):
        RsdCondition(
            target_day=date(2026, 12, 1),
            min_fraction=0.8,
            max_fraction=0.2,
        )


def test_condition_rejects_unknown_mode() -> None:
    with pytest.raises(InvalidSearch):
        RsdCondition(  # type: ignore[arg-type]
            target_day=date(2026, 12, 1),
            min_fraction=0.5,
            mode="within",
        )


def test_include_matches_only_present_values_in_range() -> None:
    condition = RsdCondition(
        target_day=date(2026, 12, 1),
        min_fraction=0.4,
        max_fraction=0.6,
    )
    assert condition.matches(0.5)
    assert condition.matches(0.4)
    assert condition.matches(0.6)
    assert not condition.matches(0.39)
    assert not condition.matches(0.61)
    assert not condition.matches(None)


def test_exclude_matches_outside_and_null() -> None:
    condition = RsdCondition(
        target_day=date(2026, 12, 1),
        min_fraction=0.4,
        max_fraction=0.6,
        mode="exclude",
    )
    assert not condition.matches(0.5)
    assert condition.matches(0.39)
    assert condition.matches(0.61)
    assert condition.matches(None)


# -- target day -------------------------------------------------------------


@pytest.mark.parametrize("offset", [-40, -1, 0, 1, 30, 365])
def test_target_instant_lands_on_the_target_study_day(offset: int) -> None:
    target = NOW.date() + timedelta(days=offset)
    instant = target_instant(CALENDAR, NOW, target)
    assert CALENDAR.study_day(instant).value == target


def test_target_instant_preserves_clock_offset() -> None:
    target = NOW.date() + timedelta(days=10)
    instant = target_instant(CALENDAR, NOW, target)
    assert instant.timetz().replace(tzinfo=None) == NOW.timetz().replace(
        tzinfo=None
    )


# -- resolution -------------------------------------------------------------


def test_engine_parity_for_include_and_exclude_bounds() -> None:
    engine = RustFsrsEngine()
    preset = default_preset()
    decay = -preset.scheduler.parameters[-1]
    item = input_for(1, stability=10.0, last_review=NOW - timedelta(days=7))
    condition = RsdCondition(
        target_day=(NOW + timedelta(days=14)).date(),
        min_fraction=0.1,
        max_fraction=0.99,
    )
    values = resolve_rsd_values(
        [item],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=engine,
        cache=RsdCache(),
        user_id=USER,
    )
    assert item.stability is not None
    assert item.last_review is not None
    elapsed = CALENDAR.elapsed_study_days(
        item.last_review,
        target_instant(CALENDAR, NOW, condition.target_day),
    )
    expected = engine.retrievability_at(item.stability, elapsed, decay)
    assert values[item.card_id] == pytest.approx(expected)


def test_zero_elapsed_reads_full_recall() -> None:
    engine = RustFsrsEngine()
    preset = default_preset()
    condition = RsdCondition(
        target_day=NOW.date() - timedelta(days=3),
        min_fraction=0.0,
    )
    item = input_for(2, stability=20.0, last_review=NOW)
    values = resolve_rsd_values(
        [item],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=engine,
        cache=RsdCache(),
        user_id=USER,
    )
    assert values[item.card_id] == 1.0


def test_cards_without_stability_or_last_review_have_no_estimate() -> None:
    preset = default_preset()
    condition = RsdCondition(
        target_day=(NOW + timedelta(days=10)).date(),
        min_fraction=0.0,
    )
    values = resolve_rsd_values(
        [
            input_for(3, stability=None),
            input_for(4, last_review=None),
            input_for(5, preset_id=uuid4()),
        ],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=RustFsrsEngine(),
        cache=RsdCache(),
        user_id=USER,
    )
    assert values[card(3)] is None
    assert values[card(4)] is None
    assert values[card(5)] is None


# -- cache ------------------------------------------------------------------


@dataclass
class CountingEngine:
    calls: int = 0

    def retrievability_at(
        self,
        stability: float,
        elapsed_days: int,
        decay: float,
    ) -> float:
        self.calls += 1
        return 0.5


def test_cache_hit_skips_recomputation() -> None:
    engine = CountingEngine()
    preset = default_preset()
    condition = RsdCondition(
        target_day=(NOW + timedelta(days=10)).date(),
        min_fraction=0.0,
    )
    cache = RsdCache()
    item = input_for(6)
    for _ in range(3):
        values = resolve_rsd_values(
            [item],
            presets={PRESET_ID: preset},
            calendar=CALENDAR,
            now=NOW,
            condition=condition,
            engine=engine,
            cache=cache,
            user_id=USER,
        )
        assert values[item.card_id] == 0.5
    assert engine.calls == 1


def test_changed_stability_or_last_review_invalidates_only_that_card() -> None:
    engine = CountingEngine()
    preset = default_preset()
    condition = RsdCondition(
        target_day=(NOW + timedelta(days=10)).date(),
        min_fraction=0.0,
    )
    cache = RsdCache()
    stable = input_for(7)
    resolve_rsd_values(
        [stable],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=engine,
        cache=cache,
        user_id=USER,
    )
    assert engine.calls == 1
    resolve_rsd_values(
        [stable],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=engine,
        cache=cache,
        user_id=USER,
    )
    assert engine.calls == 1
    resolve_rsd_values(
        [input_for(7, stability=12.0)],
        presets={PRESET_ID: preset},
        calendar=CALENDAR,
        now=NOW,
        condition=condition,
        engine=engine,
        cache=cache,
        user_id=USER,
    )
    assert engine.calls == 2


def test_cache_global_cap_holds_at_210k_entries() -> None:
    cache = RsdCache()
    review = NOW - timedelta(days=1)
    day = NOW.date()
    for index in range(210_000):
        cache.store(
            USER,
            day,
            UUID(int=index + 1),
            stability=10.0,
            last_review=review,
            decay=-0.1542,
            value=0.5,
        )
    assert cache.entries <= 200_000


def test_cache_keeps_at_most_two_dates_per_user() -> None:
    cache = RsdCache()
    review = NOW - timedelta(days=1)
    days = [date(2026, 12, 1), date(2026, 12, 2), date(2026, 12, 3)]
    for day in days:
        cache.store(
            USER,
            day,
            card(1),
            stability=10.0,
            last_review=review,
            decay=-0.1542,
            value=0.5,
        )
    hit_first, _ = cache.lookup(
        USER,
        days[0],
        card(1),
        stability=10.0,
        last_review=review,
        decay=-0.1542,
    )
    assert not hit_first
    for day in days[1:]:
        hit, _ = cache.lookup(
            USER,
            day,
            card(1),
            stability=10.0,
            last_review=review,
            decay=-0.1542,
        )
        assert hit


def test_cache_lock_survives_concurrent_writes() -> None:
    cache = RsdCache(max_entries=100)
    review = NOW - timedelta(days=1)

    def worker(offset: int) -> None:
        for index in range(50):
            cache.store(
                USER,
                date(2026, 12, 1),
                UUID(int=offset * 1000 + index + 1),
                stability=10.0,
                last_review=review,
                decay=-0.1542,
                value=0.5,
            )

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert cache.entries <= 100
