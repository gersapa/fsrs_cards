"""FastAPI dependencies."""

from __future__ import annotations

import secrets
from typing import Annotated, cast

from fastapi import Depends, Request, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.identity.tokens import (
    ApiTokenPrincipal,
    resolve_api_token,
)
from fsrs_cards_api.shared.errors import ApiError

bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="BearerAuth",
    description=(
        "Opaque token issued by /v1/auth/login or a management script. "
        "Required in bearer mode; local mode may also require the desktop launch token."
    ),
)


def get_context(request: Request) -> AppContext:
    return cast(AppContext, request.app.state.context)


ContextDep = Annotated[AppContext, Depends(get_context)]


def _unauthorized() -> ApiError:
    return ApiError(
        401,
        "unauthorized",
        "A valid bearer token is required.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_principal(
    context: ContextDep,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Security(bearer_scheme),
    ],
) -> ApiTokenPrincipal:
    """Resolve the local profile or a bearer token's user."""
    if context.auth_mode == "local":
        if context.local_api_token:
            if credentials is None or not secrets.compare_digest(
                credentials.credentials, context.local_api_token
            ):
                raise _unauthorized()
        return ApiTokenPrincipal(user_id=context.local_profile_id())

    if credentials is None:
        raise _unauthorized()
    with context.session_factory() as session:
        principal = resolve_api_token(
            session,
            credentials.credentials,
            now=context.clock.now_utc(),
        )
    if principal is None:
        raise _unauthorized()
    return principal


def get_current_user(
    context: ContextDep,
    principal: Annotated[ApiTokenPrincipal, Depends(get_principal)],
) -> UserId:
    """Ensure the user's defaults exist and return their ID."""
    context.content_service.ensure_defaults(principal.user_id)
    return principal.user_id


CurrentPrincipalDep = Annotated[ApiTokenPrincipal, Depends(get_principal)]
CurrentUserDep = Annotated[UserId, Depends(get_current_user)]
# Backwards-compatible name used by module routers; now auth-mode aware.
LocalUserDep = CurrentUserDep
