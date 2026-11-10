"""Application service for read-only workload forecasting and retention."""

from __future__ import annotations

from fsrs_core.adapters.fsrs import RustSimulationEngine
from fsrs_core.application import ForecastService
from fsrs_core.domain.simulation import (
    ForecastRequest,
    RetentionComparison,
    RetentionConstraint,
    WorkloadForecast,
)
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from fsrs_core.ports.scheduler_engine import SchedulerEngine
from fsrs_core.ports.simulation import SimulationEngine

from fsrs_cards_api.modules.content.models import CardFilter
from fsrs_cards_api.modules.content.ports import ContentUnitOfWorkFactory
from fsrs_cards_api.modules.content.service import ContentService

from .schemas import (
    SimulationAssumptionsOut,
    SimulationDayOut,
    SimulationForecastOut,
    SimulationForecastRequest,
    SimulationRetentionOut,
    SimulationRetentionPointOut,
    SimulationRetentionRecommendationOut,
    SimulationRetentionRequest,
)
from .scoped_uow import MAX_FORECAST_CARD_DAYS, SimulationUnitOfWorkFactory


class SimulationService:
    """Read-only forecasts over the active, non-suspended, non-buried scope."""

    def __init__(
        self,
        content_uow_factory: ContentUnitOfWorkFactory,
        content_service: ContentService,
        clock: Clock,
        scheduler_engine: SchedulerEngine,
        simulation_engine: SimulationEngine | None = None,
    ) -> None:
        self._content_uow_factory = content_uow_factory
        self._content_service = content_service
        self._clock = clock
        self._scheduler_engine = scheduler_engine
        self._simulation_engine = simulation_engine or RustSimulationEngine()

    def forecast(
        self,
        user_id: UserId,
        request: SimulationForecastRequest,
    ) -> SimulationForecastOut:
        factory = self._factory(
            user_id,
            request,
            method=request.method,
            multiplier=1,
        )
        service = self._forecast_service(factory)
        replicates = request.replicates if request.ratings == "profile" else 1
        fsrs_request = ForecastRequest(
            horizon_days=request.horizon_days,
            ratings=request.ratings,
            seed=request.seed,
            replicates=replicates,
            review_hour_local=request.review_hour_local,
            max_reviews_per_day=request.max_reviews_per_day,
            max_seconds_per_day=request.max_seconds_per_day,
        )
        if request.method == "upstream":
            result = service.forecast_upstream(user_id, fsrs_request)
        else:
            result = service.forecast(user_id, fsrs_request)
        return _forecast_out(result, factory.card_count)

    def retention(
        self,
        user_id: UserId,
        request: SimulationRetentionRequest,
    ) -> SimulationRetentionOut:
        factory = self._factory(
            user_id,
            request,
            method="schedule",
            multiplier=len(request.retentions),
        )
        service = self._forecast_service(factory)
        constraint = (
            RetentionConstraint(
                max_reviews_per_day=request.max_reviews_per_day,
                max_seconds_per_day=request.max_seconds_per_day,
            )
            if request.max_reviews_per_day is not None
            or request.max_seconds_per_day is not None
            else None
        )
        comparison = service.compare_retentions(
            user_id,
            retentions=tuple(request.retentions),
            horizon_days=request.horizon_days,
            constraint=constraint,
            ratings=request.ratings,
            seed=request.seed,
            replicates=(
                request.replicates if request.ratings == "profile" else 1
            ),
            method="grid",
        )
        return _retention_out(comparison)

    def _factory(
        self,
        user_id: UserId,
        request: SimulationForecastRequest | SimulationRetentionRequest,
        *,
        method: str,
        multiplier: int,
    ) -> SimulationUnitOfWorkFactory:
        card_filter = CardFilter(
            deck_ids=(request.deck_id,) if request.deck_id else (),
            include_subdecks=True,
            query=request.query.strip() or None,
        )
        return SimulationUnitOfWorkFactory(
            self._content_uow_factory,
            self._content_service,
            user_id,
            card_filter,
            horizon_days=request.horizon_days,
            method=method,
            ratings=request.ratings,
            replicates=request.replicates,
            multiplier=multiplier,
            max_card_days=MAX_FORECAST_CARD_DAYS,
        )

    def _forecast_service(
        self,
        factory: SimulationUnitOfWorkFactory,
    ) -> ForecastService:
        return ForecastService(
            factory,
            self._scheduler_engine,
            self._clock,
            simulation_engine=self._simulation_engine,
        )


def _forecast_out(
    forecast: WorkloadForecast,
    card_count: int,
) -> SimulationForecastOut:
    static_due = {
        day.value.isoformat(): count
        for day, count in forecast.static_forecast
    }
    include_static = forecast.assumptions.method == "schedule"
    days = [
        SimulationDayOut(
            date=day.study_day.value.isoformat(),
            new_introduced=day.new_introduced,
            learning_reviews=day.learning_reviews,
            review_reviews=day.review_reviews,
            total_reviews=day.total_reviews,
            estimated_seconds=day.estimated_seconds,
            overdue_reviews=day.overdue_reviews,
            overloaded=day.overloaded,
            static_due=(
                static_due.get(day.study_day.value.isoformat())
                if include_static
                else None
            ),
        )
        for day in forecast.days
    ]
    assumptions = forecast.assumptions
    return SimulationForecastOut(
        method=assumptions.method,
        card_count=card_count,
        horizon_days=forecast.horizon_days,
        days=days,
        total_reviews=forecast.total_reviews,
        mean_reviews_per_day=forecast.mean_reviews_per_day,
        peak_reviews_per_day=forecast.peak_reviews_per_day,
        total_seconds=forecast.total_seconds,
        overloaded_days=[
            day.value.isoformat() for day in forecast.overloaded_days
        ],
        truncated=forecast.truncated,
        backlog_at_end=forecast.backlog_at_end,
        pending_new_at_end=forecast.pending_new_at_end,
        schedule_length_days=forecast.schedule_length_days,
        measured_retention=forecast.measured_retention,
        assumptions=SimulationAssumptionsOut(
            method=assumptions.method,
            ratings=assumptions.ratings,
            seed=assumptions.seed,
            replicates=assumptions.replicates,
            review_hour_local=assumptions.review_hour_local,
            fuzzing=assumptions.fuzzing,
            daily_limits=assumptions.daily_limits,
            new_card_order=assumptions.new_card_order,
            timezone_aware=assumptions.timezone_aware,
            upstream_ignores_limits=assumptions.upstream_ignores_limits,
            notes=list(assumptions.notes),
        ),
    )


def _retention_out(comparison: RetentionComparison) -> SimulationRetentionOut:
    points = [
        SimulationRetentionPointOut(
            retention=point.retention,
            mean_reviews_per_day=point.mean_reviews_per_day,
            peak_reviews_per_day=point.peak_reviews_per_day,
            total_reviews=point.total_reviews,
            total_seconds=point.total_seconds,
            feasible=point.feasible,
        )
        for point in comparison.points
    ]
    recommended = comparison.recommended
    return SimulationRetentionOut(
        horizon_days=comparison.horizon_days,
        points=points,
        recommended=SimulationRetentionRecommendationOut(
            retention=recommended.retention,
            method=recommended.method,
            feasible=recommended.feasible,
            official_optimum=recommended.official_optimum,
            notes=list(recommended.notes),
        ),
        official_optimum=comparison.official_optimum,
    )


__all__ = ["SimulationService"]
