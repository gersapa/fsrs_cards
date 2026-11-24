"""The adapter forwards the explicit opt-in and returns the disclosure."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from fsrs_exam_optimizer import CardState, Rating, ReviewObservation

from fsrs_cards_api.infrastructure.exam_optimizer.selection import (
    grade_model_disclosure,
    select_grade_model_for_observations,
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


def test_default_opt_in_is_off_even_with_a_large_sample() -> None:
    selection = select_grade_model_for_observations(
        _observations(400),
        personalized_opt_in=False,
    )

    assert selection.mode == "fallback"
    assert selection.personalized is False
    assert selection.model.model_id == "fsrs_profile_defaults"
    payload = selection.to_dict()
    assert payload["mode"] == "fallback"
    assert payload["sufficiency"]["sufficient"] is False
    assert any(
        warning.startswith("personalized_model_not_opted_in")
        for warning in payload["warnings"]
    )


def test_opt_in_with_a_small_sample_returns_the_model_and_a_warning() -> None:
    selection = select_grade_model_for_observations(
        _observations(60),
        personalized_opt_in=True,
    )

    assert selection.mode == "personalized"
    assert selection.personalized is True
    assert selection.sufficient is False
    payload = selection.to_dict()
    assert payload["report"] is not None
    assert any(
        warning.startswith("small_sample_opt_in")
        for warning in payload["warnings"]
    )
    assert payload["sufficiency"]["reasons"]


def test_opt_in_with_too_little_data_falls_back() -> None:
    selection = select_grade_model_for_observations(
        _observations(10),
        personalized_opt_in=True,
    )

    assert selection.mode == "fallback"
    assert selection.personalized is False
    assert any(
        warning.startswith("personalized_model_unavailable")
        for warning in selection.warnings
    )


def test_disclosure_flattens_fallback_provenance() -> None:
    selection = select_grade_model_for_observations(
        _observations(10),
        personalized_opt_in=False,
    )

    payload = grade_model_disclosure(selection)
    assert payload["mode"] == "fallback"
    assert payload["personalized"] is False
    assert payload["source"] == "fallback"
    assert payload["label"] == "fallback"
    assert payload["artifact_hash"] is None
    assert payload["model_id"] == "fsrs_profile_defaults"


def test_disclosure_flattens_fitted_provenance() -> None:
    selection = select_grade_model_for_observations(
        _observations(400),
        personalized_opt_in=True,
    )
    assert selection.mode == "personalized"

    payload = grade_model_disclosure(selection)
    report = payload["report"]
    assert isinstance(report, dict)
    assert payload["source"] == report["source"] == "real"
    assert payload["label"] == report["label"] == "personalized_calibration"
    assert payload["artifact_hash"] == report["artifact_hash"]
    assert isinstance(payload["artifact_hash"], str)
    assert len(payload["artifact_hash"]) == 64
    assert payload["personalized"] is True
