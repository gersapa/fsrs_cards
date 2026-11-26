"""Deterministic session ordering and seeded randomization (ADR 0012/0017).

Randomization changes order only. The selected set, importance bands, and daily
allowances are computed before this module runs.
"""

from __future__ import annotations

import hashlib
import random
from collections.abc import Sequence
from datetime import datetime

from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.importance import DEFAULT_IMPORTANCE_LABELS

from .models import QueueCandidate, SessionSettings

_TIER_DEFAULT_VALUES: dict[int, float] = {
    label.tier: float(label.value_tenths) for label in DEFAULT_IMPORTANCE_LABELS
}


def _effective_importance(candidate: QueueCandidate) -> float:
    """The ordering value: branch weight, resolved value, then tier default.

    Service-built candidates always carry an ``importance_value`` (and usually
    a composed ``weight``). The tier default keeps direct unit-test candidates
    expressive; production ordering never falls through to it.
    """
    if candidate.weight is not None:
        return candidate.weight
    if candidate.importance_value is not None:
        return float(candidate.importance_value)
    return _TIER_DEFAULT_VALUES.get(candidate.importance_tier, 20.0)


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
    # Higher effective importance sorts first.
    importance_key = -_effective_importance(candidate)
    if due_first:
        return (_time_key(candidate), importance_key, _id_key(candidate))
    return (importance_key, _time_key(candidate), _id_key(candidate))


def _within_band(
    items: Sequence[QueueCandidate],
    rng: random.Random,
) -> list[QueueCandidate]:
    bands: dict[float, list[QueueCandidate]] = {}
    for item in items:
        bands.setdefault(_effective_importance(item), []).append(item)
    ordered: list[QueueCandidate] = []
    for importance in sorted(bands, reverse=True):
        band = bands[importance]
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
            -_effective_importance(candidate),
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
