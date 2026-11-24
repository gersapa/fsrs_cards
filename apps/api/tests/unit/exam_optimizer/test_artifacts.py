"""The observations export loader fits a content-free stored model."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest
from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import CardState, Rating, ReviewObservation

from fsrs_cards_api.infrastructure.exam_optimizer.artifacts import (
    fit_observations_artifact,
    fitted_model_from_artifact,
)
from fsrs_cards_api.infrastructure.exam_optimizer.errors import (
    GradeModelArtifactInvalid,
    GradeModelUnavailable,
)


def _observations(count: int) -> tuple[ReviewObservation, ...]:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    ratings = tuple(Rating)
    return tuple(
        ReviewObservation(
            card_id=f"card-{index % 5}",
            review_time=start + timedelta(hours=index),
            study_day=date(2026, 1, 1) + timedelta(days=index // 24),
            rating=ratings[index % len(ratings)],
            state_before=CardState.REVIEW,
            state_after=CardState.REVIEW,
            sequence=index,
            log_id=f"log-{index}",
        )
        for index in range(count)
    )


def _payload(user_id: UserId, *, count: int) -> dict[str, object]:
    observations = _observations(count)
    return {
        "schema": "exam_calibration_observations/1",
        "generated_at": datetime(2026, 1, 1, tzinfo=UTC).isoformat(),
        "source": "real",
        "personalized": False,
        "user_id": str(user_id),
        "window": {"since": None, "until": None},
        "include_post_reset": False,
        "count": count,
        "eligible_count": count,
        "total_count": count,
        "excluded_post_reset": 0,
        "minimum_data": {
            "minimum_observations": 50,
            "eligible_observations": count,
            "meets_minimum": count >= 50,
        },
        "observations": [
            observation.to_dict() for observation in observations
        ],
        "reset_boundaries": [],
        "real_fitting": {
            "gated": True,
            "statement": "personalized fitting is opt-in and sample-gated",
        },
        "warnings": [],
    }


def test_fit_returns_aggregate_data_without_review_rows() -> None:
    user_id = UserId(uuid4())

    fitted = fit_observations_artifact(_payload(user_id, count=60), user_id=user_id)

    assert fitted.personalized is True
    assert fitted.source == "real"
    assert fitted.label == "personalized_calibration"
    assert fitted.total_observations == 60
    assert len(fitted.artifact_hash) == 64
    serialized = json.dumps(
        {
            "model": fitted.model,
            "disclosure": fitted.disclosure,
            "export": fitted.export,
        }
    )
    assert "card-" not in serialized
    assert "log-" not in serialized
    assert str(user_id) not in serialized


def test_fit_rejects_an_export_from_another_profile() -> None:
    owner = UserId(uuid4())
    caller = UserId(uuid4())

    with pytest.raises(GradeModelArtifactInvalid):
        fit_observations_artifact(_payload(owner, count=60), user_id=caller)


def test_fit_rejects_a_sample_too_small_to_fit() -> None:
    user_id = UserId(uuid4())

    with pytest.raises(GradeModelUnavailable) as raised:
        fit_observations_artifact(_payload(user_id, count=10), user_id=user_id)

    assert any(
        warning.startswith("personalized_model_unavailable")
        for warning in raised.value.warnings
    )


def test_stored_model_round_trips_without_the_export() -> None:
    user_id = UserId(uuid4())
    fitted = fit_observations_artifact(_payload(user_id, count=60), user_id=user_id)

    model, disclosure = fitted_model_from_artifact(
        fitted.model, fitted.disclosure
    )

    assert model.artifact_hash == fitted.artifact_hash
    assert disclosure["personalized"] is True
    assert disclosure["source"] == "real"
    report = disclosure["report"]
    assert isinstance(report, dict)
    assert report["artifact_hash"] == fitted.artifact_hash
