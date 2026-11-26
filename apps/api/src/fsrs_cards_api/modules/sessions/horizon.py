"""Ahead horizon and ordering (ADR 0016)."""

from __future__ import annotations

import random
from collections.abc import Sequence
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State

from .errors import InvalidScope
from .models import QueueCandidate, SessionSettings
from .queue import _effective_importance


def local_day_end(now: datetime, days: int, tz: ZoneInfo) -> datetime:
    """End of the local calendar day ``days`` days from today, as UTC.

    Independent of ``day_start_hour``. Constructing local midnight with the
    zone handles DST offsets, including non-hour zones.
    """
    if days < 1:
        raise InvalidScope("the ahead horizon must be at least one day")
    local_date = now.astimezone(tz).date() + timedelta(days=days)
    end_local = datetime.combine(
        local_date + timedelta(days=1),
        time(0, 0),
        tzinfo=tz,
    )
    return end_local.astimezone(UTC)


def ahead_eligible(card: Card, now: datetime, horizon_end: datetime) -> bool:
    return (
        card.state is State.REVIEW
        and now < card.due
        and card.due < horizon_end
    )


def order_ahead(
    candidates: Sequence[QueueCandidate],
    settings: SessionSettings,
    seed: int,
    tz: ZoneInfo,
) -> list[QueueCandidate]:
    """Earliest due day first, effective importance within the day."""
    def band(candidate: QueueCandidate) -> date:
        return candidate.card.due.astimezone(tz).date()

    ordered = sorted(
        candidates,
        key=lambda candidate: (
            band(candidate),
            -_effective_importance(candidate),
            candidate.card.due,
            candidate.card.id,
        ),
    )
    if settings.randomization_mode == "off" or len(ordered) < 2:
        return ordered
    rng = random.Random(seed)
    bands: dict[date, list[QueueCandidate]] = {}
    for candidate in ordered:
        bands.setdefault(band(candidate), []).append(candidate)
    shuffled: list[QueueCandidate] = []
    for key in sorted(bands):
        group = bands[key]
        rng.shuffle(group)
        shuffled.extend(group)
    return shuffled
