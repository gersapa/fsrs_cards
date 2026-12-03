"""Graphics statistics report endpoint."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi.exceptions import RequestValidationError

from fsrs_cards_api.modules.statistics.schemas import (
    GraphicsStatsOut,
    GraphicsStatsQuery,
    OverviewStatsOut,
    StepsStatsOut,
    StepsStatsQuery,
)
from fsrs_cards_api.modules.statistics.service import GraphicsStatisticsService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["statistics"])


def _service(context: ContextDep) -> GraphicsStatisticsService:
    return context.statistics_service


ServiceDep = Annotated[GraphicsStatisticsService, Depends(_service)]


@router.get("/stats/overview", response_model=OverviewStatsOut)
def overview_stats(
    user: LocalUserDep,
    service: ServiceDep,
    deck_id: UUID | None = None,
    query: str = "",
    all_time: bool = False,
) -> OverviewStatsOut:
    return service.overview(
        user,
        deck_id=deck_id,
        query=query,
        all_time=all_time,
    )


@router.get("/stats/graphics", response_model=GraphicsStatsOut)
def graphics_stats(
    user: LocalUserDep,
    service: ServiceDep,
    query: Annotated[GraphicsStatsQuery, Depends()],
) -> GraphicsStatsOut:
    return service.report(user, query.to_options())


@router.get("/stats/steps", response_model=StepsStatsOut)
def steps_stats(
    user: LocalUserDep,
    service: ServiceDep,
    query: Annotated[StepsStatsQuery, Depends()],
) -> StepsStatsOut:
    if query.scope == "preset" and query.preset_id is None:
        raise RequestValidationError(
            [
                {
                    "type": "missing",
                    "loc": ("query", "preset_id"),
                    "msg": "Field required",
                    "input": None,
                }
            ]
        )
    return service.steps_stats(user, query.to_options())


__all__ = ["router"]
