"""Revision Simulator endpoints: defaults, create, and poll."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from fsrs_cards_api.infrastructure.exam_optimizer.revision import DEFAULT_WORKERS
from fsrs_cards_api.modules.revision_simulator.schemas import (
    RevisionSimulationAcceptedOut,
    RevisionSimulationDefaultsOut,
    RevisionSimulationJobOut,
)
from fsrs_cards_api.modules.revision_simulator.service import (
    RevisionSimulationService,
)
from fsrs_cards_api.shared.dependencies import ContextDep, CurrentUserDep

router = APIRouter(prefix="/v1/revision-simulations", tags=["revision-simulator"])


def _service(context: ContextDep) -> RevisionSimulationService:
    return context.revision_simulation_service


ServiceDep = Annotated[RevisionSimulationService, Depends(_service)]


@router.get("/defaults", response_model=RevisionSimulationDefaultsOut)
def defaults(
    user: CurrentUserDep,
    service: ServiceDep,
) -> RevisionSimulationDefaultsOut:
    """The starting request built from the profile's preset and calendar settings."""
    return service.defaults(user)


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=RevisionSimulationAcceptedOut,
)
def create(
    user: CurrentUserDep,
    service: ServiceDep,
    body: dict[str, Any],
    workers: Annotated[int, Query()] = DEFAULT_WORKERS,
) -> RevisionSimulationAcceptedOut:
    """Start one synthetic revision simulation in a dedicated worker process."""
    return RevisionSimulationAcceptedOut(
        job_id=service.create(user, body, workers)
    )


@router.get("/{job_id}", response_model=RevisionSimulationJobOut)
def get(
    job_id: str,
    user: CurrentUserDep,
    service: ServiceDep,
) -> RevisionSimulationJobOut:
    """Poll a job; a failed job still returns 200 with a sanitized error."""
    return service.get(user, job_id)


__all__ = ["router"]
