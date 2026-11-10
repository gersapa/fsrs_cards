"""Pydantic schemas for the read-only simulation API."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

MAX_FORECAST_HORIZON_DAYS = 365
MAX_FORECAST_REPLICATES = 10
MAX_RETENTION_POINTS = 10
MIN_RETENTION = 0.70
MAX_RETENTION = 0.99
MIN_REVIEW_SECONDS_PER_DAY = 0.0
MAX_REVIEW_SECONDS_PER_DAY = 86_400.0
MAX_REVIEWS_PER_DAY = 10_000


class SimulationForecastRequest(BaseModel):
    horizon_days: int = Field(default=30, ge=1, le=MAX_FORECAST_HORIZON_DAYS)
    ratings: Literal["good", "profile"] = "good"
    method: Literal["schedule", "upstream"] = "schedule"
    seed: int = Field(default=42, ge=0, le=2_147_483_647)
    replicates: int = Field(default=1, ge=1, le=MAX_FORECAST_REPLICATES)
    review_hour_local: int | None = Field(default=None, ge=0, le=23)
    deck_id: UUID | None = None
    query: str = Field(default="", max_length=500)
    max_reviews_per_day: int | None = Field(
        default=None, ge=0, le=MAX_REVIEWS_PER_DAY
    )
    max_seconds_per_day: float | None = Field(
        default=None,
        ge=MIN_REVIEW_SECONDS_PER_DAY,
        le=MAX_REVIEW_SECONDS_PER_DAY,
    )


class SimulationDayOut(BaseModel):
    date: str
    new_introduced: int
    learning_reviews: int
    review_reviews: int
    total_reviews: int
    estimated_seconds: float
    overdue_reviews: int
    overloaded: bool
    static_due: int | None = None


class SimulationAssumptionsOut(BaseModel):
    method: str
    ratings: str
    seed: int | None
    replicates: int
    review_hour_local: int
    fuzzing: bool
    daily_limits: bool
    new_card_order: str
    timezone_aware: bool
    upstream_ignores_limits: bool
    notes: list[str]


class SimulationForecastOut(BaseModel):
    method: str
    card_count: int
    horizon_days: int
    days: list[SimulationDayOut]
    total_reviews: int
    mean_reviews_per_day: float
    peak_reviews_per_day: int
    total_seconds: float
    overloaded_days: list[str]
    truncated: bool
    backlog_at_end: int
    pending_new_at_end: int
    schedule_length_days: int | None
    measured_retention: float | None
    assumptions: SimulationAssumptionsOut


class SimulationRetentionRequest(BaseModel):
    retentions: list[float] = Field(
        default_factory=lambda: [0.80, 0.85, 0.90, 0.95],
        min_length=2,
        max_length=MAX_RETENTION_POINTS,
    )
    horizon_days: int = Field(default=90, ge=1, le=MAX_FORECAST_HORIZON_DAYS)
    ratings: Literal["good", "profile"] = "profile"
    seed: int = Field(default=42, ge=0, le=2_147_483_647)
    replicates: int = Field(default=1, ge=1, le=MAX_FORECAST_REPLICATES)
    max_reviews_per_day: int | None = Field(
        default=None, ge=0, le=MAX_REVIEWS_PER_DAY
    )
    max_seconds_per_day: float | None = Field(
        default=None,
        ge=MIN_REVIEW_SECONDS_PER_DAY,
        le=MAX_REVIEW_SECONDS_PER_DAY,
    )
    deck_id: UUID | None = None
    query: str = Field(default="", max_length=500)

    @field_validator("retentions")
    @classmethod
    def _validate_retentions(cls, value: list[float]) -> list[float]:
        if len(set(value)) != len(value):
            raise ValueError("retentions must be unique")
        for retention in value:
            if not MIN_RETENTION <= retention <= MAX_RETENTION:
                raise ValueError(
                    f"retentions must be between {MIN_RETENTION} and "
                    f"{MAX_RETENTION}"
                )
        return value


class SimulationRetentionPointOut(BaseModel):
    retention: float
    mean_reviews_per_day: float
    peak_reviews_per_day: int
    total_reviews: int
    total_seconds: float
    feasible: bool


class SimulationRetentionRecommendationOut(BaseModel):
    retention: float
    method: str
    feasible: bool
    official_optimum: float | None = None
    notes: list[str]


class SimulationRetentionOut(BaseModel):
    horizon_days: int
    points: list[SimulationRetentionPointOut]
    recommended: SimulationRetentionRecommendationOut
    official_optimum: float | None


__all__ = [
    "MAX_FORECAST_HORIZON_DAYS",
    "MAX_FORECAST_REPLICATES",
    "MAX_RETENTION_POINTS",
    "SimulationAssumptionsOut",
    "SimulationDayOut",
    "SimulationForecastOut",
    "SimulationForecastRequest",
    "SimulationRetentionOut",
    "SimulationRetentionPointOut",
    "SimulationRetentionRecommendationOut",
    "SimulationRetentionRequest",
]
