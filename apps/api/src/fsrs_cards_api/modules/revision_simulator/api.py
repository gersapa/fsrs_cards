"""Revision Simulator endpoints: defaults, create, and poll."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status

from fsrs_cards_api.modules.revision_simulator.schemas import (
    RevisionSimulationAcceptedOut,
    RevisionSimulationCreate,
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
    """Defaults for both the profile and the shipped synthetic collection."""
    return service.defaults(user)


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=RevisionSimulationAcceptedOut,
)
def create(
    user: CurrentUserDep,
    service: ServiceDep,
    body: RevisionSimulationCreate,
) -> RevisionSimulationAcceptedOut:
    """Start one revision simulation in a dedicated worker process."""
    return RevisionSimulationAcceptedOut(
        job_id=service.create(
            user,
            body.source,
            body.request,
            body.workers,
        )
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
