"""Unit tests for the portable calibration observations export (ADR 0187)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest
from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import CardState, Rating, ReviewObservation

from fsrs_cards_api.infrastructure.exam_optimizer.observations import (
    DEFAULT_MINIMUM_OBSERVATIONS,
    OBSERVATIONS_EXPORT_SCHEMA,
    REAL_FITTING_GATE,
    eligible_observations,
    observations_export_payload,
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
        elapsed_study_days=0,
        elapsed_engine_days=0,
        parameters_hash="hash-a",
        timezone="UTC",
        day_start_hour=4,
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


def test_eligible_observations_drop_post_reset_episodes() -> None:
    readiness = summarize_observations(_history_with_reset())

    eligible = eligible_observations(readiness)

    assert len(eligible) == 4
    assert {item.card_id for item in eligible} == {"card-a", "card-b"}
    assert all(item.log_id != "log-card-a-3" for item in eligible)
    assert readiness.excluded_post_reset == 1


def test_eligible_observations_are_canonically_ordered() -> None:
    readiness = summarize_observations(_history_with_reset())

    first = [item.log_id for item in eligible_observations(readiness)]
    second = [item.log_id for item in eligible_observations(readiness)]

    assert first == second
    assert first == [
        "log-card-a-0",
        "log-card-a-1",
        "log-card-a-2",
        "log-card-b-0",
    ]


def test_export_payload_is_json_serializable_and_claims_no_model() -> None:
    readiness = summarize_observations(_history_with_reset())
    user_id = _user_id()

    payload = observations_export_payload(readiness, user_id=user_id)

    json.dumps(payload)  # must not raise
    assert payload["schema"] == OBSERVATIONS_EXPORT_SCHEMA
    assert payload["schema"] == "exam_calibration_observations/1"
    assert payload["source"] == "real"
    assert payload["personalized"] is False
    assert payload["user_id"] == str(user_id)
    assert payload["window"] == {"since": None, "until": None}
    assert payload["include_post_reset"] is False
    assert payload["count"] == 4
    assert payload["eligible_count"] == 4
    assert payload["total_count"] == 5
    assert payload["excluded_post_reset"] == 1
    assert len(payload["observations"]) == 4
    assert len(payload["reset_boundaries"]) == 1
    assert payload["reset_boundaries"][0]["card_id"] == "card-a"
    assert payload["minimum_data"] == {
        "minimum_observations": DEFAULT_MINIMUM_OBSERVATIONS,
        "eligible_observations": 4,
        "meets_minimum": False,
    }
    assert payload["real_fitting"] == {
        "gated": True,
        "statement": REAL_FITTING_GATE,
    }
    assert isinstance(payload["warnings"], list)
    assert payload["warnings"][0] == REAL_FITTING_GATE


def test_export_defaults_to_eligible_and_excludes_the_reset_row() -> None:
    readiness = summarize_observations(_history_with_reset())

    payload = observations_export_payload(readiness, user_id=_user_id())

    log_ids = [item["log_id"] for item in payload["observations"]]
    assert log_ids == [
        "log-card-a-0",
        "log-card-a-1",
        "log-card-a-2",
        "log-card-b-0",
    ]
    assert "log-card-a-3" not in log_ids
    assert payload["observations"][0]["rating"] == Rating.GOOD.name
    assert payload["observations"][0]["state_before"] == CardState.NEW.name


def test_include_post_reset_appends_diagnostic_rows() -> None:
    readiness = summarize_observations(_history_with_reset())

    payload = observations_export_payload(
        readiness,
        user_id=_user_id(),
        include_post_reset=True,
    )

    assert payload["include_post_reset"] is True
    assert payload["count"] == 5
    assert payload["total_count"] == 5
    assert payload["excluded_post_reset"] == 1
    log_ids = [item["log_id"] for item in payload["observations"]]
    assert log_ids == [
        "log-card-a-0",
        "log-card-a-1",
        "log-card-a-2",
        "log-card-a-3",
        "log-card-b-0",
    ]


def test_export_window_is_echoed_for_provenance() -> None:
    readiness = summarize_observations(_history_with_reset())
    since = BASE_TIME - timedelta(days=1)
    until = BASE_TIME + timedelta(days=1)

    payload = observations_export_payload(
        readiness,
        user_id=_user_id(),
        since=since,
        until=until,
    )

    assert payload["window"] == {
        "since": since.isoformat(),
        "until": until.isoformat(),
    }


def test_export_rejects_a_naive_or_inverted_window() -> None:
    readiness = summarize_observations(_history_with_reset())

    with pytest.raises(ValueError, match="timezone-aware"):
        observations_export_payload(
            readiness,
            user_id=_user_id(),
            since=datetime(2026, 1, 1),
        )
    with pytest.raises(ValueError, match="timezone-aware"):
        observations_export_payload(
            readiness,
            user_id=_user_id(),
            until=datetime(2026, 1, 1),
        )
    with pytest.raises(ValueError, match="after"):
        observations_export_payload(
            readiness,
            user_id=_user_id(),
            since=BASE_TIME + timedelta(days=1),
            until=BASE_TIME,
        )


def test_export_of_empty_history_stays_well_formed() -> None:
    readiness = summarize_observations([])

    payload = observations_export_payload(readiness, user_id=_user_id())

    assert payload["count"] == 0
    assert payload["observations"] == []
    assert payload["real_fitting"]["gated"] is True


def _user_id() -> UserId:
    return UserId(uuid4())
