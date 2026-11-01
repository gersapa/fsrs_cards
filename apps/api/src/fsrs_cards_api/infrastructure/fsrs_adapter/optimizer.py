"""FSRS-6 parameter optimization over stored review logs.

The optimizer is a Rust extension (``fsrs-rs-python``) owned by this adapter so
the rest of the application still talks only about presets and parameters. It
fits a new 21-value parameter vector from the append-only review history; it
never schedules cards or writes due dates.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence

from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.ids import CardId
from fsrs_rs_python import FSRS, FSRSItem, FSRSReview

# Below this many logs the fit is mostly noise. Anki historically required 400
# reviews; more data is meaningfully better, so the UI also recommends 1,000.
MIN_OPTIMIZATION_REVIEWS = 400
RECOMMENDED_OPTIMIZATION_REVIEWS = 1_000


class InsufficientReviewHistory(Exception):
    """There is not enough long-term review data to fit parameters."""


def build_fsrs_items(logs: Iterable[ReviewLog]) -> list[FSRSItem]:
    """Build the cumulative review sequences the optimizer expects.

    ``delta_t`` is the number of study days since the previous review of the
    same card, so same-day repetitions are kept as zero-gap steps. A snapshot is
    emitted only when a positive gap closes, which mirrors the reference
    ``fsrs-rs-python`` example and avoids learning-only prefixes.
    """

    by_card: dict[CardId, list[ReviewLog]] = defaultdict(list)
    for log in logs:
        by_card[log.card_id].append(log)

    items: list[FSRSItem] = []
    for card_logs in by_card.values():
        card_logs.sort(key=lambda log: (log.review_time, log.id))
        reviews: list[FSRSReview] = []
        for log in card_logs:
            delta = log.elapsed_study_days
            reviews.append(FSRSReview(rating=int(log.rating), delta_t=delta))
            if delta > 0:
                items.append(FSRSItem(reviews=list(reviews)))
    return [item for item in items if item.long_term_review_cnt() > 0]


def optimize_parameters(
    logs: Sequence[ReviewLog],
    current_parameters: Sequence[float],
) -> tuple[list[float], int, int]:
    """Return ``(parameters, review_count, card_count)`` for one preset."""

    if len(logs) < MIN_OPTIMIZATION_REVIEWS:
        raise InsufficientReviewHistory(
            f"{len(logs)} reviews; at least {MIN_OPTIMIZATION_REVIEWS} are required"
        )
    card_count = len({log.card_id for log in logs})
    items = build_fsrs_items(logs)
    if not items:
        raise InsufficientReviewHistory(
            "no reviews span more than one study day, so no long-term fit is possible"
        )
    optimized = FSRS(parameters=list(current_parameters)).compute_parameters(items)
    parameters = [float(value) for value in optimized]
    if len(parameters) != 21:
        raise InsufficientReviewHistory(
            f"optimizer returned {len(parameters)} parameters, expected 21"
        )
    return parameters, len(logs), card_count
