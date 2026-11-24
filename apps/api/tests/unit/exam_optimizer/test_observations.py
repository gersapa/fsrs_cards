"""Unit tests for the read-only calibration observation helpers."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest
from fsrs_exam_optimizer import CardState, InvalidScenario, Rating, ReviewObservation

from fsrs_cards_api.infrastructure.exam_optimizer.observations import (
    REAL_FITTING_GATE,
    calibration_pipeline_check,
    minimum_data_check,
    observation_from_row,
    observations_from_payload,
    summarize_observations,
)

BASE_TIME = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


def _observation(
    *,
    card_id: str = "card-a",
    minute: int = 0,
    sequence: int = 0,
    log_id: str | None = None,
    rating: Rating = Rating.GOOD,
    state_before: CardState = CardState.NEW,
    state_after: CardState = CardState.LEARNING,
    elapsed_study_days: int = 0,
    parameters_hash: str | None = "hash-a",
    timezone: str | None = "UTC",
    day_start_hour: int | None = 4,
) -> ReviewObservation:
    return ReviewObservation(
        card_id=card_id,
        review_time=BASE_TIME + timedelta(minutes=minute),
        study_day=date(2026, 1, 1) + timedelta(days=minute),
        rating=rating,
        state_before=state_before,
        state_after=state_after,
        sequence=sequence,
        log_id=log_id or f"log-{card_id}-{sequence}",
        elapsed_study_days=elapsed_study_days,
        elapsed_engine_days=elapsed_study_days,
        parameters_hash=parameters_hash,
        timezone=timezone,
        day_start_hour=day_start_hour,
    )


def _history_with_reset() -> list[ReviewObservation]:
    return [
        _observation(minute=0, sequence=0, state_before=CardState.NEW),
        _observation(minute=1, sequence=1, state_before=CardState.LEARNING),
        _observation(minute=2, sequence=2, state_before=CardState.REVIEW),
        # Reintroduction: a new episode even though the sequence keeps rising.
        _observation(
            minute=3,
            sequence=3,
            rating=Rating.AGAIN,
            state_before=CardState.NEW,
        ),
        _observation(card_id="card-b", minute=4, sequence=0),
    ]


def test_summarize_reports_counts_episodes_and_reset_boundaries() -> None:
    readiness = summarize_observations(_history_with_reset())

    assert readiness.total_observations == 5
    assert readiness.episode_count == 3
    assert readiness.reset_episode_count == 1
    assert readiness.excluded_post_reset == 1
    assert readiness.eligible_observations == 4

    assert [len(episode.observations) for episode in readiness.episodes] == [3, 1, 1]
    assert [episode.starts_at_reset for episode in readiness.episodes] == [
        False,
        True,
        False,
    ]
    assert readiness.episodes[1].card_id == "card-a"
    assert readiness.episodes[1].index == 1

    assert dict(readiness.rating_distribution) == {"AGAIN": 1, "GOOD": 4}
    assert dict(readiness.state_distribution) == {
        "LEARNING": 1,
        "NEW": 3,
        "REVIEW": 1,
    }


def test_reset_boundary_points_at_the_last_pre_reset_observation() -> None:
    readiness = summarize_observations(_history_with_reset())

    (boundary,) = readiness.reset_boundaries
    assert boundary.card_id == "card-a"
    assert boundary.episode_index == 1
    assert boundary.starts_at == BASE_TIME + timedelta(minutes=3)
    assert boundary.observation_count == 1
    assert boundary.preceding_observation_at == BASE_TIME + timedelta(minutes=2)


def test_warnings_state_the_real_fitting_gate_and_reset_exclusion() -> None:
    readiness = summarize_observations(_history_with_reset())

    assert readiness.warnings[0] == REAL_FITTING_GATE
    assert "opt-in and sample-gated" in readiness.warnings[0]
    assert any("reset_boundaries_detected" in warning for warning in readiness.warnings)
    assert any("1 observation(s) after a reset" in warning for warning in readiness.warnings)


def test_changed_parameters_and_timezone_are_reported() -> None:
    observations = [
        _observation(minute=0, sequence=0, parameters_hash="hash-a"),
        _observation(
            minute=1,
            sequence=1,
            state_before=CardState.LEARNING,
            parameters_hash="hash-b",
            timezone="Europe/Berlin",
            day_start_hour=3,
        ),
    ]

    readiness = summarize_observations(observations)

    joined = " ".join(readiness.warnings)
    assert "parameters_hash_changed" in joined
    assert "timezone_changed" in joined
    assert "day_start_hour_changed" in joined


def test_empty_history_is_reported_without_failing() -> None:
    readiness = summarize_observations([])

    assert readiness.total_observations == 0
    assert readiness.eligible_observations == 0
    assert readiness.episodes == ()
    assert any("no_reviews" in warning for warning in readiness.warnings)


def test_duplicate_log_ids_are_rejected() -> None:
    duplicate = "same-log"
    observations = [
        _observation(minute=0, sequence=0, log_id=duplicate),
        _observation(minute=1, sequence=1, log_id=duplicate),
    ]

    with pytest.raises(InvalidScenario):
        summarize_observations(observations)


def test_to_dict_exposes_the_report_shape() -> None:
    payload = summarize_observations(_history_with_reset()).to_dict()

    assert payload["total_observations"] == 5
    assert payload["episode_count"] == 3
    assert payload["reset_episode_count"] == 1
    assert payload["excluded_post_reset"] == 1
    assert payload["eligible_observations"] == 4
    assert payload["rating_distribution"] == {"AGAIN": 1, "GOOD": 4}
    assert len(payload["episodes"]) == 3
    assert len(payload["reset_boundaries"]) == 1
    assert isinstance(payload["warnings"], list)


def test_minimum_data_check_uses_eligible_observations() -> None:
    readiness = summarize_observations(_history_with_reset())

    strict = minimum_data_check(readiness, 5)
    exact = minimum_data_check(readiness, 4)
    loose = minimum_data_check(readiness, 0)

    assert strict.eligible_observations == 4
    assert strict.meets_minimum is False
    assert exact.meets_minimum is True
    assert loose.meets_minimum is True
    assert readiness.minimum_check(5).to_dict() == {
        "minimum_observations": 5,
        "eligible_observations": 4,
        "meets_minimum": False,
    }
    with pytest.raises(ValueError):
        minimum_data_check(readiness, -1)


def test_observation_from_row_maps_every_available_field() -> None:
    card_id = uuid4()
    log_id = uuid4()
    row: dict[str, object] = {
        "card_id": card_id,
        "review_time": datetime(2026, 1, 1, 12, 0, tzinfo=UTC),
        "study_day": date(2026, 1, 2),
        "rating": 2,
        "state_before": 1,
        "state_after": 2,
        "sequence": 7,
        "log_id": log_id,
        "step_before": 1,
        "step_after": None,
        "stability_before": None,
        "stability_after": 3.5,
        "difficulty_before": None,
        "difficulty_after": 5.25,
        "elapsed_study_days": 2,
        "elapsed_engine_days": 1,
        "scheduled_interval_days": 3,
        "scheduled_interval_seconds": 259200,
        "duration_ms": 1200,
        "preset_version": 4,
        "parameters_hash": "abc123",
        "effective_desired_retention": 0.9,
        "timezone": "Europe/Berlin",
        "day_start_hour": 4,
    }

    observation = observation_from_row(row)

    assert observation.card_id == str(card_id)
    assert observation.log_id == str(log_id)
    assert observation.rating is Rating.HARD
    assert observation.state_before is CardState.LEARNING
    assert observation.state_after is CardState.REVIEW
    assert observation.sequence == 7
    assert observation.step_before == 1
    assert observation.step_after is None
    assert observation.stability_after == 3.5
    assert observation.difficulty_after == 5.25
    assert observation.elapsed_study_days == 2
    assert observation.elapsed_engine_days == 1
    assert observation.scheduled_interval_days == 3
    assert observation.scheduled_interval_seconds == 259200
    assert observation.duration_ms == 1200
    assert observation.preset_version == 4
    assert observation.parameters_hash == "abc123"
    assert observation.effective_desired_retention == 0.9
    assert observation.timezone == "Europe/Berlin"
    assert observation.day_start_hour == 4
    assert observation.source_kind is None


def test_observation_from_row_coerces_a_naive_timestamp_to_utc() -> None:
    row: dict[str, object] = {
        "card_id": "card-a",
        "review_time": datetime(2026, 1, 1, 12, 0),
        "study_day": "2026-01-01",
        "rating": 3,
        "state_before": 0,
        "state_after": 1,
        "sequence": 0,
        "log_id": "log-a",
        "elapsed_study_days": 0,
        "elapsed_engine_days": 0,
    }

    observation = observation_from_row(row)

    assert observation.review_time.tzinfo is UTC
    assert observation.study_day == date(2026, 1, 1)


def test_observation_from_row_rejects_a_missing_column() -> None:
    with pytest.raises(ValueError):
        observation_from_row({"card_id": "card-a"})


def test_payload_parser_accepts_names_and_integers() -> None:
    payload = {
        "observations": [
            {
                "card_id": "card-a",
                "review_time": "2026-01-01T12:00:00+00:00",
                "study_day": "2026-01-01",
                "rating": "GOOD",
                "state_before": "NEW",
                "state_after": "LEARNING",
            },
            {
                "card_id": "card-a",
                "review_time": "2026-01-02T12:00:00+00:00",
                "study_day": "2026-01-02",
                "rating": 4,
                "state_before": 1,
                "state_after": 2,
                "sequence": 1,
                "log_id": "log-1",
                "elapsed_study_days": 1,
            },
        ]
    }

    observations = observations_from_payload(payload)

    assert len(observations) == 2
    assert observations[0].rating is Rating.GOOD
    assert observations[0].state_before is CardState.NEW
    assert observations[0].study_day == date(2026, 1, 1)
    assert observations[1].rating is Rating.EASY
    assert observations[1].state_before is CardState.LEARNING
    assert observations[1].sequence == 1


def test_payload_parser_rejects_invalid_values() -> None:
    with pytest.raises(ValueError):
        observations_from_payload({"not": "a list"})
    with pytest.raises(ValueError):
        observations_from_payload(
            [
                {
                    "card_id": "card-a",
                    "review_time": "2026-01-01T12:00:00+00:00",
                    "study_day": "2026-01-01",
                    "rating": 9,
                    "state_before": 0,
                    "state_after": 1,
                }
            ]
        )


def _synthetic_history(count: int) -> list[ReviewObservation]:
    observations: list[ReviewObservation] = []
    active_states = (
        CardState.LEARNING,
        CardState.REVIEW,
        CardState.RELEARNING,
    )
    ratings = (Rating.AGAIN, Rating.HARD, Rating.GOOD, Rating.EASY)
    for index in range(count):
        observations.append(
            ReviewObservation(
                card_id="card-synthetic",
                review_time=BASE_TIME + timedelta(minutes=index),
                study_day=date(2026, 1, 1) + timedelta(days=index),
                rating=ratings[index % len(ratings)],
                state_before=(
                    CardState.NEW
                    if index == 0
                    else active_states[index % len(active_states)]
                ),
                state_after=active_states[(index + 1) % len(active_states)],
                sequence=index,
                log_id=f"log-{index}",
                elapsed_study_days=index % 3,
                elapsed_engine_days=index % 3,
            )
        )
    return observations


def test_calibration_pipeline_check_uses_the_synthetic_source() -> None:
    result = calibration_pipeline_check(
        _synthetic_history(60),
        minimum_observations=50,
    )

    assert result["status"] == "ok"
    report = result["report"]
    assert isinstance(report, dict)
    assert report["source"] == "synthetic"
    assert report["label"] == "synthetic_calibration"
    assert report["personalized"] is False


def test_calibration_pipeline_check_reports_insufficient_data() -> None:
    result = calibration_pipeline_check(
        _synthetic_history(5),
        minimum_observations=50,
    )

    assert result["status"] == "unavailable"
    assert "InsufficientBehaviorData" in str(result["error"])
