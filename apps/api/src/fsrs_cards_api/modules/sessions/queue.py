"""Deterministic session ordering and seeded randomization (ADR 0012/0017).

Randomization changes order only. The selected set, importance bands, and daily
allowances are computed before this module runs.
"""

from __future__ import annotations

import hashlib
import random
from collections.abc import Mapping, Sequence
from datetime import datetime

from fsrs_core.kernel.ids import CardId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.content.importance import DEFAULT_IMPORTANCE_LABELS

from .models import DisplayOrder, QueueCandidate, SessionSettings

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


def _deck_key(candidate: QueueCandidate) -> tuple[tuple[int, str], ...]:
    return candidate.meta.deck_path if candidate.meta is not None else ()


def _note_id(candidate: QueueCandidate) -> str:
    if candidate.meta is None or candidate.meta.note_id is None:
        return ""
    return str(candidate.meta.note_id)


def _template_key(candidate: QueueCandidate) -> str:
    if candidate.meta is None or candidate.meta.template_key is None:
        return ""
    return candidate.meta.template_key


def _card_ordinal(candidate: QueueCandidate) -> int:
    return candidate.meta.card_ordinal if candidate.meta is not None else 0


def _interval_seconds(candidate: QueueCandidate) -> float:
    last_review = candidate.card.last_review
    if last_review is None:
        return 0.0
    return (candidate.card.due - last_review).total_seconds()


def _difficulty(candidate: QueueCandidate) -> float:
    return (
        candidate.card.difficulty
        if candidate.card.difficulty is not None
        else 5.0
    )


def _retrievability(candidate: QueueCandidate) -> float:
    return (
        candidate.retrievability
        if candidate.retrievability is not None
        else 0.0
    )


def _random_ranks(
    candidates: Sequence[QueueCandidate],
    rng: random.Random,
) -> dict[CardId, int]:
    ids = sorted((candidate.card.id for candidate in candidates), key=str)
    rng.shuffle(ids)
    return {card_id: index for index, card_id in enumerate(ids)}


def _note_ranks(
    candidates: Sequence[QueueCandidate],
    rng: random.Random,
) -> dict[str, int]:
    note_ids = sorted(
        {
            _note_id(candidate)
            for candidate in candidates
            if _note_id(candidate)
        }
    )
    rng.shuffle(note_ids)
    return {note_id: index for index, note_id in enumerate(note_ids)}


def _review_sort_key(
    candidate: QueueCandidate,
    display: DisplayOrder,
    random_rank: Mapping[CardId, int],
) -> tuple[object, ...]:
    order = display.review_sort_order
    card = candidate.card
    if order == "due_random":
        return (card.due, random_rank.get(card.id, 0), str(card.id))
    if order == "due_deck":
        return (card.due, _deck_key(candidate), str(card.id))
    if order == "deck_due":
        return (_deck_key(candidate), card.due, str(card.id))
    if order == "ascending_intervals":
        return (_interval_seconds(candidate), card.due, str(card.id))
    if order == "descending_intervals":
        return (-_interval_seconds(candidate), card.due, str(card.id))
    if order == "easy_first":
        return (_difficulty(candidate), card.due, str(card.id))
    if order == "difficult_first":
        return (-_difficulty(candidate), card.due, str(card.id))
    if order == "ascending_retrievability":
        return (_retrievability(candidate), card.due, str(card.id))
    if order == "descending_retrievability":
        return (-_retrievability(candidate), card.due, str(card.id))
    if order == "random":
        return (random_rank.get(card.id, 0),)
    if order == "order_added":
        return (card.created_at, str(card.id))
    # latest_added
    return (-card.created_at.timestamp(), str(card.id))


def _new_sort_key(
    candidate: QueueCandidate,
    display: DisplayOrder,
    random_rank: Mapping[CardId, int],
    note_rank: Mapping[str, int],
) -> tuple[object, ...]:
    order = display.new_sort_order
    if order == "order_gathered":
        return ()
    if order == "card_type_order":
        return (_template_key(candidate), _card_ordinal(candidate))
    if order == "card_type_random":
        return (
            _template_key(candidate),
            random_rank.get(candidate.card.id, 0),
        )
    if order == "random_note_card_type":
        return (
            note_rank.get(_note_id(candidate), 0),
            _template_key(candidate),
            _card_ordinal(candidate),
        )
    # random
    return (random_rank.get(candidate.card.id, 0),)


def _interleave(
    reviews: Sequence[QueueCandidate],
    mixed: Sequence[QueueCandidate],
) -> list[QueueCandidate]:
    """Spread ``mixed`` deterministically through ``reviews``."""
    if not mixed:
        return list(reviews)
    if not reviews:
        return list(mixed)
    merged: list[QueueCandidate] = []
    review_index = 0
    mixed_index = 0
    review_total = len(reviews)
    mixed_total = len(mixed)
    while review_index < review_total or mixed_index < mixed_total:
        if mixed_index >= mixed_total or (
            review_index < review_total
            and (review_index + 1) * mixed_total
            <= (mixed_index + 1) * review_total
        ):
            merged.append(reviews[review_index])
            review_index += 1
        else:
            merged.append(mixed[mixed_index])
            mixed_index += 1
    return merged


def _display_order_candidates(
    candidates: Sequence[QueueCandidate],
    display: DisplayOrder,
    rng: random.Random,
) -> list[QueueCandidate]:
    random_rank = _random_ranks(candidates, rng)
    note_rank = _note_ranks(candidates, rng)
    same_day = sorted(
        (
            candidate
            for candidate in candidates
            if candidate.category == "learning" and not candidate.interday
        ),
        key=lambda candidate: (
            candidate.card.due,
            -_effective_importance(candidate),
            candidate.card.id,
        ),
    )
    interday = sorted(
        (
            candidate
            for candidate in candidates
            if candidate.category == "learning" and candidate.interday
        ),
        key=lambda candidate: (
            candidate.card.due,
            -_effective_importance(candidate),
            candidate.card.id,
        ),
    )
    reviews = sorted(
        (
            candidate
            for candidate in candidates
            if candidate.category == "review"
        ),
        key=lambda candidate: (
            -_effective_importance(candidate),
            *_review_sort_key(candidate, display, random_rank),
        ),
    )
    new = sorted(
        (candidate for candidate in candidates if candidate.category == "new"),
        key=lambda candidate: (
            -_effective_importance(candidate),
            *_new_sort_key(candidate, display, random_rank, note_rank),
        ),
    )

    mixed: list[QueueCandidate] = []
    before: list[Sequence[QueueCandidate]] = []
    after: list[Sequence[QueueCandidate]] = []
    if display.interday_order == "before":
        before.append(interday)
    elif display.interday_order == "mix":
        mixed.extend(interday)
    if display.new_review_order == "before":
        before.append(new)
    elif display.new_review_order == "mix":
        mixed.extend(new)
    if display.interday_order == "after":
        after.append(interday)
    if display.new_review_order == "after":
        after.append(new)

    if mixed:
        mixed.sort(
            key=lambda candidate: (
                -_effective_importance(candidate),
                str(candidate.card.id),
            )
        )
    review_block = _interleave(reviews, mixed)
    ordered = list(same_day)
    for block in before:
        ordered.extend(block)
    ordered.extend(review_block)
    for block in after:
        ordered.extend(block)
    return ordered


def order_candidates(
    candidates: Sequence[QueueCandidate],
    settings: SessionSettings,
    seed: int,
) -> list[QueueCandidate]:
    if settings.display_order is not None:
        return _display_order_candidates(
            candidates,
            settings.display_order,
            random.Random(seed),
        )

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
