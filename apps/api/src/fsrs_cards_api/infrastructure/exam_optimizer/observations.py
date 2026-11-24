"""Read-only calibration observations built from the append-only review log.

The app maps its ``review_logs`` rows to the optimizer's neutral
``ReviewObservation`` contract, orders them with the library's canonical
``sort_observations``, and segments them with ``split_reset_episodes``. Nothing
here writes, schedules, or fits a model. Personalized fitting is opt-in and
sample-gated: the adapter selects a fitted model only when the user asks and the
optimizer's sufficiency guardrail passes (ADRs 0184, 0188).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from types import MappingProxyType
from typing import Final, cast

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    CardState,
    ExamOptimizerError,
    ObservationEpisode,
    Rating,
    ReviewObservation,
    calibrate_grade_model,
    sort_observations,
    split_reset_episodes,
)
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import review_log_order

REAL_FITTING_GATE: Final[str] = (
    "personalized_fitting_opt_in: personalized fitting is opt-in and "
    "sample-gated; this report is readiness evidence unless a request opts in "
    "and the optimizer's sufficiency guardrail passes."
)

# Version of the portable observations artifact (ADR 0187). Bump only on a
# backwards-incompatible shape change; the optimizer-side loader will key on it.
OBSERVATIONS_EXPORT_SCHEMA: Final[str] = "exam_calibration_observations/1"

# The export carries no caller-configured threshold yet, so it reports the same
# default the readiness CLI uses. A future producer/loader may stamp the ratified
# value from the optimizer's sufficiency guardrail.
DEFAULT_MINIMUM_OBSERVATIONS: Final[int] = 50

_MISSING: Final[object] = object()


@dataclass(frozen=True, slots=True)
class ResetBoundary:
    """One detected reset episode's boundary for a card."""

    card_id: str
    episode_index: int
    starts_at: datetime
    observation_count: int
    preceding_observation_at: datetime | None

    def to_dict(self) -> dict[str, object]:
        return {
            "card_id": self.card_id,
            "episode_index": self.episode_index,
            "starts_at": self.starts_at.isoformat(),
            "observation_count": self.observation_count,
            "preceding_observation_at": (
                None
                if self.preceding_observation_at is None
                else self.preceding_observation_at.isoformat()
            ),
        }


@dataclass(frozen=True, slots=True)
class MinimumDataCheck:
    """Whether the eligible (pre-reset) history meets a minimum count."""

    minimum_observations: int
    eligible_observations: int
    meets_minimum: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "minimum_observations": self.minimum_observations,
            "eligible_observations": self.eligible_observations,
            "meets_minimum": self.meets_minimum,
        }


@dataclass(frozen=True, slots=True)
class ObservationReadiness:
    """A read-only readiness summary over one user's review history."""

    observations: tuple[ReviewObservation, ...]
    episodes: tuple[ObservationEpisode, ...]
    reset_boundaries: tuple[ResetBoundary, ...]
    reset_episode_count: int
    excluded_post_reset: int
    rating_distribution: Mapping[str, int]
    state_distribution: Mapping[str, int]
    warnings: tuple[str, ...]

    def __post_init__(self) -> None:
        object.__setattr__(self, "observations", tuple(self.observations))
        object.__setattr__(self, "episodes", tuple(self.episodes))
        object.__setattr__(self, "reset_boundaries", tuple(self.reset_boundaries))
        object.__setattr__(
            self,
            "rating_distribution",
            MappingProxyType(dict(self.rating_distribution)),
        )
        object.__setattr__(
            self,
            "state_distribution",
            MappingProxyType(dict(self.state_distribution)),
        )
        object.__setattr__(self, "warnings", tuple(self.warnings))

    @property
    def total_observations(self) -> int:
        return len(self.observations)

    @property
    def episode_count(self) -> int:
        return len(self.episodes)

    @property
    def eligible_observations(self) -> int:
        """Observations before any reset; the input a future fit may use."""

        return self.total_observations - self.excluded_post_reset

    def minimum_check(self, minimum_observations: int) -> MinimumDataCheck:
        return minimum_data_check(self, minimum_observations)

    def to_dict(self) -> dict[str, object]:
        return {
            "total_observations": self.total_observations,
            "episode_count": self.episode_count,
            "reset_episode_count": self.reset_episode_count,
            "excluded_post_reset": self.excluded_post_reset,
            "eligible_observations": self.eligible_observations,
            "rating_distribution": dict(self.rating_distribution),
            "state_distribution": dict(self.state_distribution),
            "reset_boundaries": [
                boundary.to_dict() for boundary in self.reset_boundaries
            ],
            "episodes": [
                {
                    "card_id": episode.card_id,
                    "index": episode.index,
                    "observation_count": len(episode.observations),
                    "starts_at_reset": episode.starts_at_reset,
                }
                for episode in self.episodes
            ],
            "warnings": list(self.warnings),
        }


def observation_from_row(row: Mapping[str, object]) -> ReviewObservation:
    """Map one ``review_logs`` row to the optimizer's neutral observation."""

    return ReviewObservation(
        card_id=_required_str(row, "card_id"),
        review_time=_as_utc(_required(row, "review_time")),
        study_day=_as_date(_required(row, "study_day")),
        rating=Rating(_required_int(row, "rating")),
        state_before=CardState(_required_int(row, "state_before")),
        state_after=CardState(_required_int(row, "state_after")),
        sequence=_required_int(row, "sequence"),
        log_id=_required_str(row, "log_id"),
        step_before=_optional_int(row, "step_before"),
        step_after=_optional_int(row, "step_after"),
        stability_before=_optional_float(row, "stability_before"),
        stability_after=_optional_float(row, "stability_after"),
        difficulty_before=_optional_float(row, "difficulty_before"),
        difficulty_after=_optional_float(row, "difficulty_after"),
        elapsed_study_days=_required_int(row, "elapsed_study_days"),
        elapsed_engine_days=_required_int(row, "elapsed_engine_days"),
        scheduled_interval_days=_optional_int(row, "scheduled_interval_days"),
        scheduled_interval_seconds=_optional_int(row, "scheduled_interval_seconds"),
        duration_ms=_optional_int(row, "duration_ms"),
        preset_version=_optional_int(row, "preset_version"),
        parameters_hash=_optional_str(row, "parameters_hash"),
        effective_desired_retention=_optional_float(
            row, "effective_desired_retention"
        ),
        timezone=_optional_str(row, "timezone"),
        day_start_hour=_optional_int(row, "day_start_hour"),
        source_kind=None,
    )


def summarize_observations(
    observations: Iterable[ReviewObservation],
) -> ObservationReadiness:
    """Order observations and summarize reset-safe readiness numbers.

    The library owns both the canonical order and the reset segmentation, so the
    app never re-derives either rule.
    """

    ordered = sort_observations(observations)
    episodes = split_reset_episodes(ordered)
    reset_episodes = tuple(
        episode for episode in episodes if episode.starts_at_reset
    )
    excluded_post_reset = sum(
        len(episode.observations) for episode in reset_episodes
    )
    boundaries = _reset_boundaries(episodes)
    rating_distribution = _distribution(
        observation.rating.name for observation in ordered
    )
    state_distribution = _distribution(
        observation.state_before.name for observation in ordered
    )
    return ObservationReadiness(
        observations=ordered,
        episodes=episodes,
        reset_boundaries=boundaries,
        reset_episode_count=len(reset_episodes),
        excluded_post_reset=excluded_post_reset,
        rating_distribution=rating_distribution,
        state_distribution=state_distribution,
        warnings=_warnings(ordered, boundaries, excluded_post_reset),
    )


def minimum_data_check(
    readiness: ObservationReadiness,
    minimum_observations: int,
) -> MinimumDataCheck:
    """Apply the configured minimum to eligible (pre-reset) observations."""

    if minimum_observations < 0:
        raise ValueError("minimum_observations must be non-negative")
    eligible = readiness.eligible_observations
    return MinimumDataCheck(
        minimum_observations=minimum_observations,
        eligible_observations=eligible,
        meets_minimum=eligible >= minimum_observations,
    )


def eligible_observations(
    readiness: ObservationReadiness,
) -> tuple[ReviewObservation, ...]:
    """Flatten the pre-reset episodes in canonical, reproducible order.

    A reset boundary (ADR 0180/F-10) starts a new episode that calibration must
    never train across, so only episodes where ``starts_at_reset`` is false are
    eligible for a future fit. The result is re-sorted with the library's
    canonical order so the export is deterministic even though episodes are
    grouped per card.
    """

    return sort_observations(
        observation
        for episode in readiness.episodes
        if not episode.starts_at_reset
        for observation in episode.observations
    )


def observations_export_payload(
    readiness: ObservationReadiness,
    *,
    user_id: UserId,
    since: datetime | None = None,
    until: datetime | None = None,
    include_post_reset: bool = False,
) -> dict[str, object]:
    """Build the portable observations artifact (schema 1, ADR 0187).

    The payload is JSON-serializable and read-only: it carries no fitted model
    and claims no personalization. By default it contains only the eligible
    (pre-reset) observations; ``include_post_reset=True`` appends the excluded
    post-reset observations for diagnostics only and must never be used as fit
    input. ``since``/``until`` are the window the readiness was read with and are
    echoed for provenance; this function does not re-query or re-filter.

    The artifact is local-only: every entry is a per-review row for one user, so
    it must not be uploaded or copied into a shared backup without an explicit
    request. The optimizer can load it as ``exam_calibration_observations/1``;
    ``real_fitting.gated`` is always true because a plan or comparison only
    fits a personalized model when the request opts in and the sufficiency
    guardrail passes.
    """

    _require_aware("since", since)
    _require_aware("until", until)
    if since is not None and until is not None and since > until:
        raise ValueError("since must not be after until")

    included = (
        readiness.observations
        if include_post_reset
        else eligible_observations(readiness)
    )
    minimum = readiness.minimum_check(DEFAULT_MINIMUM_OBSERVATIONS)
    return {
        "schema": OBSERVATIONS_EXPORT_SCHEMA,
        "generated_at": datetime.now(UTC).isoformat(),
        "source": "real",
        "personalized": False,
        "user_id": str(user_id),
        "window": {
            "since": None if since is None else since.isoformat(),
            "until": None if until is None else until.isoformat(),
        },
        "include_post_reset": include_post_reset,
        "count": len(included),
        "eligible_count": readiness.eligible_observations,
        "total_count": readiness.total_observations,
        "excluded_post_reset": readiness.excluded_post_reset,
        "minimum_data": minimum.to_dict(),
        "observations": [observation.to_dict() for observation in included],
        "reset_boundaries": [
            boundary.to_dict() for boundary in readiness.reset_boundaries
        ],
        "real_fitting": {
            "gated": True,
            "statement": REAL_FITTING_GATE,
        },
        "warnings": list(readiness.warnings),
    }


def calibration_pipeline_check(
    observations: Sequence[ReviewObservation],
    *,
    minimum_observations: int = 50,
) -> dict[str, object]:
    """Exercise the optimizer's synthetic calibration pipeline read-only.

    The ``source`` is pinned to ``"synthetic"`` by this adapter; a real per-user
    fit is available only through the explicit opt-in selection path.
    """

    try:
        _model, report = calibrate_grade_model(
            observations,
            source="synthetic",
            minimum_observations=minimum_observations,
        )
    except ExamOptimizerError as exc:
        return {
            "status": "unavailable",
            "error": f"{type(exc).__name__}: {exc}",
        }
    return {"status": "ok", "report": report.to_dict()}


def observations_from_payload(payload: object) -> tuple[ReviewObservation, ...]:
    """Parse a synthetic fixture payload into neutral observations.

    The fixture is a JSON list, or an object with an ``observations`` list.
    Ratings and states may be names (``"GOOD"``) or integer values.
    """

    raw: object = payload
    if isinstance(payload, Mapping):
        raw = payload.get("observations")
    if not isinstance(raw, list):
        raise ValueError("synthetic fixture must be a list or have an observations list")
    return tuple(_observation_from_payload(item) for item in raw)


def read_observations(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
) -> ObservationReadiness:
    """Read one user's review logs without writing.

    ``since`` is an inclusive lower bound and ``until`` an exclusive upper bound
    on ``review_time``. Both must be timezone-aware. Rows are read in the app's
    canonical ``(review_time, sequence, log_id)`` order, then passed through the
    library's ``sort_observations`` and ``split_reset_episodes``.
    """

    _require_aware("since", since)
    _require_aware("until", until)
    if since is not None and until is not None and since > until:
        raise ValueError("since must not be after until")

    query = select(
        review_logs.c.card_id,
        review_logs.c.review_time,
        review_logs.c.study_day,
        review_logs.c.rating,
        review_logs.c.state_before,
        review_logs.c.state_after,
        review_logs.c.sequence,
        review_logs.c.log_id,
        review_logs.c.step_before,
        review_logs.c.step_after,
        review_logs.c.stability_before,
        review_logs.c.stability_after,
        review_logs.c.difficulty_before,
        review_logs.c.difficulty_after,
        review_logs.c.elapsed_study_days,
        review_logs.c.elapsed_engine_days,
        review_logs.c.scheduled_interval_days,
        review_logs.c.scheduled_interval_seconds,
        review_logs.c.duration_ms,
        review_logs.c.preset_version,
        review_logs.c.parameters_hash,
        review_logs.c.effective_desired_retention,
        review_logs.c.timezone,
        review_logs.c.day_start_hour,
    ).where(review_logs.c.user_id == user_id)
    if since is not None:
        query = query.where(review_logs.c.review_time >= since)
    if until is not None:
        query = query.where(review_logs.c.review_time < until)
    query = query.order_by(*review_log_order())

    with session_factory() as session:
        rows = session.execute(query).mappings().all()

    observations = tuple(
        observation_from_row(cast("Mapping[str, object]", row)) for row in rows
    )
    return summarize_observations(observations)


def _reset_boundaries(
    episodes: Sequence[ObservationEpisode],
) -> tuple[ResetBoundary, ...]:
    by_card: dict[str, list[ObservationEpisode]] = {}
    for episode in episodes:
        by_card.setdefault(episode.card_id, []).append(episode)

    boundaries: list[ResetBoundary] = []
    for card_id in sorted(by_card):
        card_episodes = by_card[card_id]
        for position, episode in enumerate(card_episodes):
            if not episode.starts_at_reset:
                continue
            previous = card_episodes[position - 1] if position > 0 else None
            boundaries.append(
                ResetBoundary(
                    card_id=card_id,
                    episode_index=episode.index,
                    starts_at=episode.observations[0].review_time,
                    observation_count=len(episode.observations),
                    preceding_observation_at=(
                        None
                        if previous is None
                        else previous.observations[-1].review_time
                    ),
                )
            )
    return tuple(boundaries)


def _warnings(
    observations: Sequence[ReviewObservation],
    boundaries: Sequence[ResetBoundary],
    excluded_post_reset: int,
) -> tuple[str, ...]:
    warnings = [REAL_FITTING_GATE]
    if not observations:
        warnings.append("no_reviews: the library has no review logs for this user.")
    if boundaries:
        warnings.append(
            "reset_boundaries_detected: "
            f"{len(boundaries)} post-reset episode(s); {excluded_post_reset} "
            "observation(s) after a reset are excluded from any future fit "
            "(ADR 0180/F-10)."
        )
    hashes = {
        observation.parameters_hash
        for observation in observations
        if observation.parameters_hash is not None
    }
    if len(hashes) > 1:
        warnings.append(
            "parameters_hash_changed: "
            f"{len(hashes)} distinct preset parameter hashes are present; a "
            "future fit must account for the changed FSRS parameters."
        )
    timezones = {
        observation.timezone
        for observation in observations
        if observation.timezone is not None
    }
    if len(timezones) > 1:
        warnings.append(
            "timezone_changed: "
            f"{len(timezones)} distinct timezones are present; study-day "
            "boundaries were recomputed by the app at review time."
        )
    day_start_hours = {
        observation.day_start_hour
        for observation in observations
        if observation.day_start_hour is not None
    }
    if len(day_start_hours) > 1:
        warnings.append(
            "day_start_hour_changed: "
            f"{len(day_start_hours)} distinct day-start hours are present."
        )
    return tuple(warnings)


def _distribution(values: Iterable[str]) -> Mapping[str, int]:
    counts: dict[str, int] = {}
    for value in values:
        counts[value] = counts.get(value, 0) + 1
    return MappingProxyType(dict(sorted(counts.items())))


def _require_aware(name: str, value: datetime | None) -> None:
    if value is not None and (value.tzinfo is None or value.utcoffset() is None):
        raise ValueError(f"{name} must be timezone-aware")


def _required(row: Mapping[str, object], key: str) -> object:
    try:
        return row[key]
    except KeyError as exc:
        raise ValueError(f"review log row is missing {key!r}") from exc


def _required_str(row: Mapping[str, object], key: str) -> str:
    value = _required(row, key)
    if value is None:
        raise ValueError(f"review log column {key!r} must not be null")
    return str(value)


def _required_int(row: Mapping[str, object], key: str) -> int:
    return _int_value(_required(row, key), key)


def _optional_int(row: Mapping[str, object], key: str) -> int | None:
    value = row.get(key)
    if value is None:
        return None
    return _int_value(value, key)


def _optional_float(row: Mapping[str, object], key: str) -> float | None:
    value = row.get(key)
    if value is None:
        return None
    return _float_value(value, key)


def _optional_str(row: Mapping[str, object], key: str) -> str | None:
    value = row.get(key)
    if value is None:
        return None
    return str(value)


def _int_value(value: object, key: str) -> int:
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        return int(value)
    raise TypeError(f"review log column {key!r} is not an integer")


def _float_value(value: object, key: str) -> float:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    if isinstance(value, str):
        return float(value)
    raise TypeError(f"review log column {key!r} is not a number")


def _as_utc(value: object) -> datetime:
    if isinstance(value, str):
        return _as_utc(datetime.fromisoformat(value))
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)
    raise TypeError(f"review log timestamp is not a datetime: {type(value)!r}")


def _as_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        return date.fromisoformat(value)
    raise TypeError(f"review log study day is not a date: {type(value)!r}")


def _observation_from_payload(item: object) -> ReviewObservation:
    if not isinstance(item, Mapping):
        raise ValueError("each synthetic observation must be an object")
    return ReviewObservation(
        card_id=_payload_str(item, "card_id"),
        review_time=_payload_review_time(item),
        study_day=_payload_date(item, "study_day"),
        rating=_payload_rating(_payload_required(item, "rating")),
        state_before=_payload_state(_payload_required(item, "state_before")),
        state_after=_payload_state(_payload_required(item, "state_after")),
        sequence=_payload_optional_int(item, "sequence"),
        log_id=_payload_optional_str(item, "log_id"),
        step_before=_payload_optional_int(item, "step_before"),
        step_after=_payload_optional_int(item, "step_after"),
        stability_before=_payload_optional_float(item, "stability_before"),
        stability_after=_payload_optional_float(item, "stability_after"),
        difficulty_before=_payload_optional_float(item, "difficulty_before"),
        difficulty_after=_payload_optional_float(item, "difficulty_after"),
        elapsed_study_days=_payload_int(item, "elapsed_study_days", 0),
        elapsed_engine_days=_payload_int(item, "elapsed_engine_days", 0),
        scheduled_interval_days=_payload_optional_int(
            item, "scheduled_interval_days"
        ),
        scheduled_interval_seconds=_payload_optional_int(
            item, "scheduled_interval_seconds"
        ),
        duration_ms=_payload_optional_int(item, "duration_ms"),
        preset_version=_payload_optional_int(item, "preset_version"),
        parameters_hash=_payload_optional_str(item, "parameters_hash"),
        effective_desired_retention=_payload_optional_float(
            item, "effective_desired_retention"
        ),
        timezone=_payload_optional_str(item, "timezone"),
        day_start_hour=_payload_optional_int(item, "day_start_hour"),
        source_kind=_payload_optional_str(item, "source_kind"),
    )


def _payload_required(item: Mapping[str, object], key: str) -> object:
    if key not in item:
        raise ValueError(f"synthetic observation is missing {key!r}")
    return item[key]


def _payload_str(item: Mapping[str, object], key: str) -> str:
    value = _payload_required(item, key)
    if not isinstance(value, str) or not value:
        raise ValueError(f"synthetic observation {key!r} must be a non-empty string")
    return value


def _payload_optional_str(item: Mapping[str, object], key: str) -> str | None:
    value = item.get(key, _MISSING)
    if value is _MISSING or value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"synthetic observation {key!r} must be a string")
    return value


def _payload_int(item: Mapping[str, object], key: str, default: int) -> int:
    value = item.get(key, _MISSING)
    if value is _MISSING or value is None:
        return default
    return _payload_int_value(value, key)


def _payload_optional_int(item: Mapping[str, object], key: str) -> int | None:
    value = item.get(key, _MISSING)
    if value is _MISSING or value is None:
        return None
    return _payload_int_value(value, key)


def _payload_int_value(value: object, key: str) -> int:
    if isinstance(value, bool):
        raise ValueError(f"synthetic observation {key!r} must be an integer")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        return int(value)
    raise ValueError(f"synthetic observation {key!r} must be an integer")


def _payload_optional_float(item: Mapping[str, object], key: str) -> float | None:
    value = item.get(key, _MISSING)
    if value is _MISSING or value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    if isinstance(value, str):
        return float(value)
    raise ValueError(f"synthetic observation {key!r} must be a number")


def _payload_review_time(item: Mapping[str, object]) -> datetime:
    value = _payload_required(item, "review_time")
    try:
        return _as_utc(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            "synthetic observation 'review_time' must be an ISO-8601 datetime"
        ) from exc


def _payload_date(item: Mapping[str, object], key: str) -> date:
    value = _payload_required(item, key)
    try:
        return _as_date(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"synthetic observation {key!r} must be an ISO-8601 date"
        ) from exc


def _payload_rating(value: object) -> Rating:
    if isinstance(value, str):
        normalized = value.strip().upper()
        if normalized in Rating.__members__:
            return Rating[normalized]
        value = _payload_int_value(value, "rating")
    if isinstance(value, int) and not isinstance(value, bool):
        return Rating(value)
    raise ValueError("synthetic observation 'rating' must be a name or integer")


def _payload_state(value: object) -> CardState:
    if isinstance(value, str):
        normalized = value.strip().upper()
        if normalized in CardState.__members__:
            return CardState[normalized]
        value = _payload_int_value(value, "state")
    if isinstance(value, int) and not isinstance(value, bool):
        return CardState(value)
    raise ValueError("synthetic observation 'state_before'/'state_after' must be a name or integer")


__all__ = [
    "DEFAULT_MINIMUM_OBSERVATIONS",
    "MinimumDataCheck",
    "OBSERVATIONS_EXPORT_SCHEMA",
    "ObservationReadiness",
    "REAL_FITTING_GATE",
    "ResetBoundary",
    "calibration_pipeline_check",
    "eligible_observations",
    "minimum_data_check",
    "observation_from_row",
    "observations_export_payload",
    "observations_from_payload",
    "read_observations",
    "summarize_observations",
]
