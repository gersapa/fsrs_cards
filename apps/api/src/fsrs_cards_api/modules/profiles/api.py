"""HTTP API for the local desktop profile."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from fsrs_cards_api.modules.profiles.schemas import (
    PrepareProfileDeleteSchema,
    ProfileDeletePrepareOut,
    ProfileStatusOut,
    RemoveProfilePasswordSchema,
    RenameProfileSchema,
    SetProfilePasswordSchema,
    UnlockProfileSchema,
)
from fsrs_cards_api.modules.profiles.service import (
    ProfileService,
    ProfileStatus,
)
from fsrs_cards_api.shared.dependencies import LocalLaunchDep

router = APIRouter(prefix="/v1/profiles", tags=["profiles"])


def _service(context: LocalLaunchDep) -> ProfileService:
    return ProfileService(context)


ServiceDep = Annotated[ProfileService, Depends(_service)]


def _status_out(status: ProfileStatus) -> ProfileStatusOut:
    return ProfileStatusOut(
        user_id=status.user_id,
        display_name=status.display_name,
        locked=status.locked,
        has_password=status.has_password,
        password_min_length=status.password_min_length,
    )


def _client_ip(request: Request) -> str:
    return request.client.host if request.client is not None else "unknown"


@router.get("/status", response_model=ProfileStatusOut)
def profile_status(service: ServiceDep) -> ProfileStatusOut:
    return _status_out(service.status())


@router.post("/unlock", response_model=ProfileStatusOut)
def unlock_profile(
    payload: UnlockProfileSchema,
    request: Request,
    service: ServiceDep,
) -> ProfileStatusOut:
    return _status_out(
        service.unlock(payload.password, client_ip=_client_ip(request))
    )


@router.put("/password", response_model=ProfileStatusOut)
def set_profile_password(
    payload: SetProfilePasswordSchema,
    service: ServiceDep,
) -> ProfileStatusOut:
    return _status_out(
        service.set_password(
            current_password=payload.current_password,
            new_password=payload.new_password,
        )
    )


@router.post("/password/remove", response_model=ProfileStatusOut)
def remove_profile_password(
    payload: RemoveProfilePasswordSchema,
    service: ServiceDep,
) -> ProfileStatusOut:
    return _status_out(
        service.remove_password(current_password=payload.current_password)
    )


@router.post("/rename", response_model=ProfileStatusOut)
def rename_profile(
    payload: RenameProfileSchema,
    service: ServiceDep,
) -> ProfileStatusOut:
    return _status_out(
        service.rename(
            name=payload.name,
            current_password=payload.current_password,
        )
    )


@router.post("/delete/prepare", response_model=ProfileDeletePrepareOut)
def prepare_profile_delete(
    payload: PrepareProfileDeleteSchema,
    service: ServiceDep,
) -> ProfileDeletePrepareOut:
    authorization = service.prepare_delete(payload.password)
    return ProfileDeletePrepareOut(
        token=authorization.token,
        backup_path=authorization.backup_path,
        expires_at_unix=authorization.expires_at_unix,
    )
