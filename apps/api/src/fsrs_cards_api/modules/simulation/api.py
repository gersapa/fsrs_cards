"""Read-only simulation and workload-forecast endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from fsrs_cards_api.modules.simulation.schemas import (
    SimulationForecastOut,
    SimulationForecastRequest,
    SimulationRetentionOut,
    SimulationRetentionRequest,
)
from fsrs_cards_api.modules.simulation.service import SimulationService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/simulation", tags=["simulation"])


def _service(context: ContextDep) -> SimulationService:
    return context.simulation_service


ServiceDep = Annotated[SimulationService, Depends(_service)]


@router.post("/forecast", response_model=SimulationForecastOut)
def forecast(
    user: LocalUserDep,
    service: ServiceDep,
    body: SimulationForecastRequest,
) -> SimulationForecastOut:
    return service.forecast(user, body)


@router.post("/retention", response_model=SimulationRetentionOut)
def retention(
    user: LocalUserDep,
    service: ServiceDep,
    body: SimulationRetentionRequest,
) -> SimulationRetentionOut:
    return service.retention(user, body)


__all__ = ["router"]
