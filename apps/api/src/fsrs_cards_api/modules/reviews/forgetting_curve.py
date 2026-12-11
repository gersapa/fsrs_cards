"""Build the read-only forgetting-curve projection for one card.

The only FSRS operation here is ``retrievability_at`` / ``retrievability_at_seconds``
on the scheduler engine. Intervals, sampling, range windows, and the forecast
horizon are presentation concerns; they contain no FSRS math.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from fsrs_core.domain.card import Card
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.enums import State

from .models import (
    CurveMode,
    CurveRange,
    ForgettingCurve,
    ForgettingCurvePoint,
    ForgettingCurveReview,
)

_U32_MAX = 2**32 - 1
_SECONDS_PER_DAY = 86_400
_RANGE_DAYS: dict[CurveRange, int] = {"week": 7, "month": 30, "year": 365}
_POINT_BUDGET = 1200
_REVIEW_BUDGET = 300
_MIN_INTERVAL_SAMPLES = 6
_MIN_GLOBAL_STEP_SECONDS = 3_600.0
_FORECAST_FLOOR_SECONDS = _SECONDS_PER_DAY
_FORECAST_CAP = timedelta(days=365)


class CurveEngine(Protocol):
    """The pure retrievability primitives the curve needs."""

    def retrievability_at(
        self,
        stability: float,
        elapsed_days: int,
        decay: float,
    ) -> float: ...

    def retrievability_at_seconds(
        self,
        stability: float,
        seconds_elapsed: int,
        decay: float,
    ) -> float: ...


@dataclass(frozen=True, slots=True)
class _Segment:
    index: int
    start: datetime
    end: datetime
    stability: float
    difficulty: float
    decay: float
    utc_offset_minutes: int
    end_retrievability: float | None


@dataclass(frozen=True, slots=True)
class _Candidate:
    point: ForgettingCurvePoint
    essential: bool


def _clamp_seconds(seconds: float) -> int:
    return max(0, min(_U32_MAX, int(round(seconds))))


def _clamp_retrievability(value: float) -> float:
    if not math.isfinite(value):
        return 0.0
    return min(1.0, max(0.0, value))


def _safe_retrievability(
    engine: CurveEngine,
    stability: float,
    elapsed_seconds: int,
    decay: float,
) -> float | None:
    if not math.isfinite(stability) or stability <= 0:
        return None
    if not math.isfinite(decay) or decay >= 0:
        return None
    return _clamp_retrievability(
        engine.retrievability_at_seconds(
            stability,
            _clamp_seconds(elapsed_seconds),
            decay,
        )
    )


def _forecast_end(
    *,
    card: Card,
    last_log: ReviewLog,
    now: datetime,
) -> datetime | None:
    """The due date plus one scheduled interval, capped at one year.

    A sub-day learning step still gets a visible day of tail; an overdue card
    starts the extension at today. A card with no active memory (a reset to
    NEW) has no tail at all.
    """

    if card.state is State.NEW or card.stability is None or card.last_review is None:
        return None
    extension = max(
        _FORECAST_FLOOR_SECONDS,
        min(_U32_MAX, last_log.scheduled_interval_seconds),
    )
    extension_delta = min(timedelta(seconds=extension), _FORECAST_CAP)
    anchor = card.due if card.due >= now else now
    return anchor + extension_delta


def _review_markers(
    *,
    logs: Sequence[ReviewLog],
    engine: CurveEngine,
    decay_for: Callable[[ReviewLog], float],
) -> tuple[ForgettingCurveReview, ...]:
    markers: list[ForgettingCurveReview] = []
    for index, log in enumerate(logs):
        before: float | None = None
        if (
            index > 0
            and log.state_before is not State.NEW
            and log.stability_before is not None
        ):
            decay = decay_for(log)
            if math.isfinite(decay) and decay < 0 and log.stability_before > 0:
                before = _clamp_retrievability(
                    engine.retrievability_at(
                        log.stability_before,
                        max(0, log.elapsed_engine_days),
                        decay,
                    )
                )
        markers.append(
            ForgettingCurveReview(
                sequence=log.sequence,
                review_time=log.review_time,
                rating=int(log.rating),
                retrievability_before=before,
                stability_after=log.stability_after,
                difficulty_after=log.difficulty_after,
                utc_offset_minutes=log.utc_offset_minutes,
            )
        )
    return tuple(markers)


def _thin(
    candidates: Sequence[_Candidate],
    *,
    budget: int,
) -> tuple[tuple[ForgettingCurvePoint, ...], bool]:
    if len(candidates) <= budget:
        return tuple(candidate.point for candidate in candidates), False
    essential = [candidate for candidate in candidates if candidate.essential]
    optional = [candidate for candidate in candidates if not candidate.essential]
    remaining = max(0, budget - len(essential))
    if remaining == 0:
        stride = max(1, math.ceil(len(essential) / budget))
        kept_essential = essential[::stride]
        if essential and kept_essential[0] is not essential[0]:
            kept_essential.insert(0, essential[0])
        if essential and kept_essential[-1] is not essential[-1]:
            kept_essential.append(essential[-1])
        return tuple(candidate.point for candidate in kept_essential), True
    stride = max(1, math.ceil(len(optional) / remaining))
    kept_optional = optional[::stride][:remaining]
    kept = sorted(
        [*essential, *kept_optional],
        key=lambda candidate: (candidate.point.at, candidate.point.segment),
    )
    return tuple(candidate.point for candidate in kept), True


def _stride_reviews(
    reviews: Sequence[ForgettingCurveReview],
    budget: int,
) -> tuple[tuple[ForgettingCurveReview, ...], bool]:
    if len(reviews) <= budget:
        return tuple(reviews), False
    stride = max(1, math.ceil(len(reviews) / budget))
    kept = list(reviews[::stride])
    if reviews and kept[-1] is not reviews[-1]:
        kept[-1] = reviews[-1]
    return tuple(kept), True


def build_forgetting_curve(
    *,
    card: Card,
    logs: Sequence[ReviewLog],
    range_: CurveRange,
    mode: CurveMode,
    now: datetime,
    engine: CurveEngine,
    decay_for: Callable[[ReviewLog], float],
    tail_decay: float,
) -> ForgettingCurve:
    """Build the curve for one card from its full, ascending review history."""

    if not logs:
        return ForgettingCurve(
            range=range_,
            mode=mode,
            now=now,
            domain_start=None,
            domain_end=None,
            forecast_end=None,
            due=None,
            points=(),
            reviews=(),
            truncated=False,
        )

    first = logs[0].review_time
    last = logs[-1]
    forecast_end = _forecast_end(card=card, last_log=last, now=now)
    curve_end = forecast_end if forecast_end is not None else last.review_time

    range_days = _RANGE_DAYS.get(range_)
    if mode == "first" and range_days is not None:
        domain_start = first
        domain_end = min(first + timedelta(days=range_days), curve_end)
    elif mode == "last" and range_days is not None:
        domain_start = max(first, now - timedelta(days=range_days))
        domain_end = max(now, curve_end)
    else:
        domain_start = first
        domain_end = curve_end
    if domain_end < domain_start:
        domain_end = domain_start

    markers = _review_markers(logs=logs, engine=engine, decay_for=decay_for)

    # One segment per review; a closed interval is governed by the next log's
    # decay (the version in effect when that repetition was graded, matching
    # the table's Ret), the open tail by the card's current preset.
    segments: list[_Segment] = []
    for index, log in enumerate(logs):
        is_last = index == len(logs) - 1
        end_retrievability: float | None = None
        if is_last:
            end = forecast_end if forecast_end is not None else log.review_time
            decay = tail_decay
        else:
            end_retrievability = markers[index + 1].retrievability_before
            end = logs[index + 1].review_time
            decay = decay_for(logs[index + 1])
        if not math.isfinite(decay) or decay >= 0:
            decay = tail_decay
        if not math.isfinite(log.stability_after) or log.stability_after <= 0:
            continue
        if end < log.review_time:
            continue
        segments.append(
            _Segment(
                index=index,
                start=log.review_time,
                end=end,
                stability=log.stability_after,
                difficulty=log.difficulty_after,
                decay=decay,
                utc_offset_minutes=log.utc_offset_minutes,
                end_retrievability=end_retrievability,
            )
        )

    visible_seconds = max(0.0, (domain_end - domain_start).total_seconds())
    global_step = max(
        _MIN_GLOBAL_STEP_SECONDS,
        visible_seconds / _POINT_BUDGET,
    )
    candidates: list[_Candidate] = []
    seen: set[tuple[datetime, int]] = set()

    def append_point(
        *,
        at: datetime,
        segment: _Segment,
        essential: bool,
        override: float | None = None,
    ) -> None:
        if at < domain_start or at > domain_end:
            return
        key = (at, segment.index)
        if key in seen:
            return
        elapsed = max(0, int((at - segment.start).total_seconds()))
        value = override
        if value is None:
            value = _safe_retrievability(
                engine,
                segment.stability,
                elapsed,
                segment.decay,
            )
        if value is None:
            return
        seen.add(key)
        candidates.append(
            _Candidate(
                point=ForgettingCurvePoint(
                    at=at,
                    retrievability=value,
                    stability=segment.stability,
                    difficulty=segment.difficulty,
                    elapsed_seconds=min(_U32_MAX, elapsed),
                    segment=segment.index,
                    phase="future" if at > now else "past",
                    utc_offset_minutes=segment.utc_offset_minutes,
                ),
                essential=essential,
            )
        )

    for segment in segments:
        start = max(segment.start, domain_start)
        end = min(segment.end, domain_end)
        if end < start:
            continue
        # The segment's own start is a post-review spike at R=1; a clipped
        # start is a decayed value inside the window.
        if segment.start >= domain_start:
            append_point(at=segment.start, segment=segment, essential=True, override=1.0)
            start = segment.start
        else:
            append_point(at=start, segment=segment, essential=True)

        duration = max(1.0, (end - start).total_seconds())
        step = max(1.0, min(global_step, duration / _MIN_INTERVAL_SAMPLES))
        step_count = int(duration // step)
        for index in range(1, step_count + 1):
            at = start + timedelta(seconds=step * index)
            if at >= end:
                break
            append_point(at=at, segment=segment, essential=False)
        if end > start:
            # The stored pre-grading value belongs to the true review instant;
            # a window clipped before it must sample the decayed value instead.
            override = segment.end_retrievability if end == segment.end else None
            append_point(at=end, segment=segment, essential=True, override=override)

    if domain_start <= now <= domain_end:
        for segment in segments:
            if segment.start <= now <= segment.end:
                append_point(at=now, segment=segment, essential=True)
                break

    candidates.sort(key=lambda candidate: (candidate.point.at, candidate.point.segment))
    points, points_truncated = _thin(candidates, budget=_POINT_BUDGET)
    visible_reviews = tuple(
        marker
        for marker in markers
        if domain_start <= marker.review_time <= domain_end
    )
    reviews, reviews_truncated = _stride_reviews(
        visible_reviews, _REVIEW_BUDGET
    )

    return ForgettingCurve(
        range=range_,
        mode=mode,
        now=now,
        domain_start=domain_start,
        domain_end=domain_end,
        forecast_end=forecast_end,
        due=card.due if card.state is not State.NEW else None,
        points=points,
        reviews=reviews,
        truncated=points_truncated or reviews_truncated,
    )
