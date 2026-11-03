"""Deterministic session ordering and seeded randomization (ADR 0012/0017).

Randomization changes order only. The selected set, priority bands, and daily
allowances are computed before this module runs.
"""

from __future__ import annotations

import hashlib
import random
from collections.abc import Sequence
from datetime import datetime

from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay

from .models import QueueCandidate, SessionSettings


def _priority(candidate: QueueCandidate) -> float:
    if candidate.weight is not None:
        return candidate.weight
    return float(candidate.priority * 50)


def _time_key(candidate: QueueCandidate) -> datetime:
    return (
        candidate.card.created_at
        if candidate.category == "new"
        else candidate.card.due
    )


def _id_key(candidate: QueueCandidate) -> CardId:
    return candidate.card.id


def strict_key(
    candidate: QueueCandidate,
    *,
    due_first: bool,
) -> tuple[float, datetime, CardId] | tuple[datetime, float, CardId]:
    # Higher effective weight sorts first.
    priority_key = -_priority(candidate)
    if due_first:
        return (_time_key(candidate), priority_key, _id_key(candidate))
    return (priority_key, _time_key(candidate), _id_key(candidate))


def _within_band(
    items: Sequence[QueueCandidate],
    rng: random.Random,
) -> list[QueueCandidate]:
    bands: dict[float, list[QueueCandidate]] = {}
    for item in items:
        bands.setdefault(_priority(item), []).append(item)
    ordered: list[QueueCandidate] = []
    for priority in sorted(bands, reverse=True):
        band = bands[priority]
        rng.shuffle(band)
        ordered.extend(band)
    return ordered


def _exploration_split(
    items: Sequence[QueueCandidate],
    percent: int,
    rng: random.Random,
) -> list[QueueCandidate]:
    if percent <= 0 or len(items) < 2:
        return list(items)
    quota = round(len(items) * percent / 100)
    if quota <= 0:
        return list(items)
    quota = min(quota, len(items))
    indices = set(rng.sample(range(len(items)), quota))
    explored = [item for index, item in enumerate(items) if index in indices]
    remaining = [item for index, item in enumerate(items) if index not in indices]
    return explored + remaining


def randomize_group(
    items: Sequence[QueueCandidate],
    settings: SessionSettings,
    rng: random.Random,
) -> list[QueueCandidate]:
    due_first = settings.within_category_order == "due_first"
    ordered = list(
        sorted(items, key=lambda candidate: strict_key(candidate, due_first=due_first))
    )
    if settings.randomization_mode == "off":
        return ordered
    banded = _within_band(ordered, rng)
    if settings.randomization_mode in ("within_band", "exploration"):
        return _exploration_split(banded, settings.exploration_percent, rng)
    return banded


def stream_seed(user_id: UserId, day: StudyDay) -> int:
    """Stable per-user, per-study-day seed for the sessionless review stream."""
    payload = f"review-stream:v1:{user_id}:{day.value}".encode()
    digest = hashlib.blake2b(payload, digest_size=8).digest()
    return int.from_bytes(digest, "big") & ((1 << 62) - 1)


def order_candidates(
    candidates: Sequence[QueueCandidate],
    settings: SessionSettings,
    seed: int,
) -> list[QueueCandidate]:
    rng = random.Random(seed)
    learning = sorted(
        (candidate for candidate in candidates if candidate.category == "learning"),
        key=lambda candidate: (
            candidate.card.due,
            -_priority(candidate),
            candidate.card.id,
        ),
    )
    reviews = [candidate for candidate in candidates if candidate.category == "review"]
    new = [candidate for candidate in candidates if candidate.category == "new"]

    if settings.category_order == "learning_review_new":
        groups = [reviews, new]
    else:
        groups = [reviews + new]

    ordered: list[QueueCandidate] = list(learning)
    for group in groups:
        ordered.extend(randomize_group(group, settings, rng))
    return ordered
