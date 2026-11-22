"""RSD (retrieval at a specified date) domain helpers.

RSD is a derived scope filter, never search grammar. A condition names one local
study day and an optional range of recall fractions. The value itself is FSRS-6
retrievability evaluated by ``fsrs_core``; this module only validates the
condition, maps the target to a study day, and caches the per-card results.

The estimate assumes no reviews between now and the target date. Cards with no
stability or no last review (New cards and legacy rows) have no estimate.
"""

from __future__ import annotations

import threading
from collections import OrderedDict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, NamedTuple, Protocol
from uuid import UUID

from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.kernel.ids import UserId
from fsrs_core.kernel.study_calendar import StudyCalendar
from fsrs_core.kernel.study_day import StudyDay

from .errors import InvalidSearch

RsdMode = Literal["include", "exclude"]

_DEFAULT_MAX_ENTRIES = 200_000
_DEFAULT_MAX_DATES_PER_USER = 2


class RsdEngine(Protocol):
    """The pure retrievability primitive RSD needs from the scheduler engine."""

    def retrievability_at(
        self,
        stability: float,
        elapsed_days: int,
        decay: float,
    ) -> float: ...


@dataclass(frozen=True, slots=True)
class RsdCondition:
    """One validated RSD scope condition.

    ``min_fraction``/``max_fraction`` are fractions in ``[0, 1]``. At least one
    bound is required. ``include`` matches only cards with an estimate inside
    the range; ``exclude`` matches cards outside the range *or* with no estimate
    (Option A, consistent with the other nullable ranges).
    """

    target_day: date
    min_fraction: float | None = None
    max_fraction: float | None = None
    mode: RsdMode = "include"

    def __post_init__(self) -> None:
        if self.min_fraction is None and self.max_fraction is None:
            raise InvalidSearch("RSD requires at least one bound.")
        if self.mode not in ("include", "exclude"):
            raise InvalidSearch("RSD mode must be include or exclude.")
        for bound in (self.min_fraction, self.max_fraction):
            if bound is not None and not 0.0 <= bound <= 1.0:
                raise InvalidSearch("RSD bounds must be between 0 and 1.")
        if (
            self.min_fraction is not None
            and self.max_fraction is not None
            and self.min_fraction > self.max_fraction
        ):
            raise InvalidSearch("RSD minimum must not exceed the maximum.")

    def within(self, value: float) -> bool:
        """Whether a present estimate falls inside the configured range."""
        if self.min_fraction is not None and value < self.min_fraction:
            return False
        if self.max_fraction is not None and value > self.max_fraction:
            return False
        return True

    def matches(self, value: float | None) -> bool:
        """Whether a card with ``value`` (or no value) belongs to this scope."""
        inside = value is not None and self.within(value)
        return inside if self.mode == "include" else not inside

    def to_json(self) -> dict[str, Any]:
        """The stored scope shape shared by sessions and saved searches."""
        return {
            "target_date": self.target_day.isoformat(),
            "min": self.min_fraction,
            "max": self.max_fraction,
            "mode": self.mode,
        }

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> RsdCondition:
        return cls(
            target_day=date.fromisoformat(str(data["target_date"])),
            min_fraction=(
                float(data["min"]) if data.get("min") is not None else None
            ),
            max_fraction=(
                float(data["max"]) if data.get("max") is not None else None
            ),
            mode=str(data.get("mode", "include")),  # type: ignore[arg-type]
        )


class RsdInput(NamedTuple):
    """The narrow card projection RSD needs; never a full ``Card`` object."""

    card_id: UUID
    preset_id: UUID
    stability: float | None
    last_review: datetime | None
    retention_override: float | None


_CacheEntry = tuple[float, datetime, float, float | None]
_DateKey = tuple[UserId, date]


class RsdCache:
    """Process-wide, per-card RSD cache.

    Keyed by ``(user, target study day)`` with one map per date. Each card entry
    records the stability, last review, and decay it was computed from, so a
    review (or a preset change) invalidates only that card. The cache is a
    global LRU capped at ``max_entries`` card entries and ``max_dates_per_user``
    dates per user; the least recently used date map is evicted first.
    """

    def __init__(
        self,
        *,
        max_entries: int = _DEFAULT_MAX_ENTRIES,
        max_dates_per_user: int = _DEFAULT_MAX_DATES_PER_USER,
    ) -> None:
        self._max_entries = max(0, max_entries)
        self._max_dates_per_user = max(1, max_dates_per_user)
        self._lock = threading.Lock()
        self._maps: OrderedDict[_DateKey, dict[UUID, _CacheEntry]] = OrderedDict()
        self._entries = 0

    @property
    def entries(self) -> int:
        """The current number of cached card entries (for tests)."""
        with self._lock:
            return self._entries

    def __len__(self) -> int:
        return self.entries

    def lookup(
        self,
        user_id: UserId,
        target_day: date,
        card_id: UUID,
        *,
        stability: float,
        last_review: datetime,
        decay: float,
    ) -> tuple[bool, float | None]:
        """Return ``(hit, value)``; a stale entry is treated as a miss."""
        key: _DateKey = (user_id, target_day)
        with self._lock:
            date_map = self._maps.get(key)
            if date_map is None:
                return False, None
            self._maps.move_to_end(key)
            entry = date_map.get(card_id)
            if entry is None:
                return False, None
            cached_stability, cached_review, cached_decay, value = entry
            if (
                cached_stability != stability
                or cached_review != last_review
                or cached_decay != decay
            ):
                return False, None
            return True, value

    def store(
        self,
        user_id: UserId,
        target_day: date,
        card_id: UUID,
        *,
        stability: float,
        last_review: datetime,
        decay: float,
        value: float | None,
    ) -> None:
        key: _DateKey = (user_id, target_day)
        with self._lock:
            date_map = self._maps.get(key)
            if date_map is None:
                self._evict_user_dates(user_id)
                date_map = {}
                self._maps[key] = date_map
            self._maps.move_to_end(key)
            if card_id not in date_map:
                self._entries += 1
            date_map[card_id] = (stability, last_review, decay, value)
            self._enforce_cap()

    def clear(self) -> None:
        with self._lock:
            self._maps.clear()
            self._entries = 0

    def _evict_user_dates(self, user_id: UserId) -> None:
        user_dates = [key for key in self._maps if key[0] == user_id]
        while len(user_dates) >= self._max_dates_per_user:
            oldest = user_dates.pop(0)
            evicted = self._maps.pop(oldest)
            self._entries -= len(evicted)

    def _enforce_cap(self) -> None:
        while self._entries > self._max_entries and self._maps:
            if len(self._maps) > 1:
                _key, evicted = self._maps.popitem(last=False)
                self._entries -= len(evicted)
                continue
            # A single date map can exceed the cap; trim its oldest cards.
            date_map = next(iter(self._maps.values()))
            while self._entries > self._max_entries and date_map:
                oldest_card = next(iter(date_map))
                del date_map[oldest_card]
                self._entries -= 1


def target_instant(
    calendar: StudyCalendar,
    now: datetime,
    target_day: date,
) -> datetime:
    """The target day at the same clock offset as ``now``.

    Retrievability only consumes whole elapsed study days, so any instant
    inside the target study day yields the same value. Keeping the offset makes
    the intent ("same clock time on that day") explicit.
    """
    today = calendar.study_day(now)
    return now + (
        calendar.day_start(StudyDay(target_day)) - calendar.day_start(today)
    )


def resolve_rsd_values(
    inputs: Sequence[RsdInput],
    *,
    presets: Mapping[UUID, SchedulingPreset],
    calendar: StudyCalendar,
    now: datetime,
    condition: RsdCondition,
    engine: RsdEngine,
    cache: RsdCache,
    user_id: UserId,
) -> dict[UUID, float | None]:
    """Resolve RSD for the given card projections, reusing the cache.

    The FSRS math stays in the engine. Decay is the negative FSRS-6 exponent
    ``-w[20]`` taken from the card's preset; the desired-retention override does
    not affect it.
    """
    target_at = target_instant(calendar, now, condition.target_day)
    decays: dict[UUID, float] = {}
    values: dict[UUID, float | None] = {}
    for item in inputs:
        preset = presets.get(item.preset_id)
        if item.stability is None or item.last_review is None or preset is None:
            values[item.card_id] = None
            continue
        if item.preset_id in decays:
            decay_value = decays[item.preset_id]
        else:
            decay_value = -float(preset.scheduler.parameters[-1])
            decays[item.preset_id] = decay_value
        elapsed = calendar.elapsed_study_days(item.last_review, target_at)
        hit, cached = cache.lookup(
            user_id,
            condition.target_day,
            item.card_id,
            stability=item.stability,
            last_review=item.last_review,
            decay=decay_value,
        )
        if hit:
            values[item.card_id] = cached
            continue
        value = engine.retrievability_at(
            item.stability,
            elapsed,
            decay_value,
        )
        cache.store(
            user_id,
            condition.target_day,
            item.card_id,
            stability=item.stability,
            last_review=item.last_review,
            decay=decay_value,
            value=value,
        )
        values[item.card_id] = value
    return values
