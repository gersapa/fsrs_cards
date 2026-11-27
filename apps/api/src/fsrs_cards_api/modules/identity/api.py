"""HTTP API for hosted email/password identity."""

from __future__ import annotations

from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from fsrs_cards_api.modules.identity.schemas import (
    AuthConfigOut,
    AuthTokenOut,
    LoginSchema,
    RegisterSchema,
    StorageKeyOut,
    UserOut,
)
from fsrs_cards_api.modules.identity.service import (
    AuthToken,
    IdentityService,
    UserProfile,
)
from fsrs_cards_api.shared.dependencies import (
    ContextDep,
    CurrentPrincipalDep,
    CurrentUserDep,
)

router = APIRouter(prefix="/v1/auth", tags=["identity"])


def _service(context: ContextDep) -> IdentityService:
    return context.identity_service


ServiceDep = Annotated[IdentityService, Depends(_service)]


def _client_ip(request: Request) -> str:
    return request.client.host if request.client is not None else "unknown"


def _user_out(profile: UserProfile) -> UserOut:
    return UserOut(
        user_id=profile.user_id,
        display_name=profile.display_name,
        email=profile.email,
        is_local=profile.is_local,
    )


def _token_out(token: AuthToken) -> AuthTokenOut:
    return AuthTokenOut(
        access_token=token.access_token,
        token_type="bearer",
        expires_at=token.expires_at,
        user=_user_out(token.user),
    )


@router.get("/config", response_model=AuthConfigOut)
def auth_config(service: ServiceDep) -> AuthConfigOut:
    config = service.config()
    return AuthConfigOut(
        auth_mode=cast(Literal["local", "bearer"], config.auth_mode),
        login_enabled=config.login_enabled,
        registration_enabled=config.registration_enabled,
        password_min_length=config.password_min_length,
    )


@router.post(
    "/register",
    response_model=AuthTokenOut,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: RegisterSchema,
    service: ServiceDep,
    request: Request,
) -> AuthTokenOut:
    token = service.register(
        email=str(payload.email),
        password=payload.password,
        display_name=payload.display_name,
        client_ip=_client_ip(request),
    )
    return _token_out(token)


@router.post("/login", response_model=AuthTokenOut)
def login(
    payload: LoginSchema,
    service: ServiceDep,
    request: Request,
) -> AuthTokenOut:
    token = service.login(
        email=str(payload.email),
        password=payload.password,
        client_ip=_client_ip(request),
    )
    return _token_out(token)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUserDep, service: ServiceDep) -> UserOut:
    return _user_out(service.me(user))


@router.get("/storage-key", response_model=StorageKeyOut)
def storage_key(
    user: CurrentUserDep,
    service: ServiceDep,
    response: Response,
) -> StorageKeyOut:
    response.headers["Cache-Control"] = "no-store"
    key = service.storage_key(user)
    if key is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="storage_key_unavailable",
        )
    return StorageKeyOut(key=key, version=1)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(principal: CurrentPrincipalDep, service: ServiceDep) -> Response:
    service.logout(principal)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
