"""FastAPI dependencies."""

from __future__ import annotations

import secrets
from typing import Annotated, cast

from fastapi import Depends, Request
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.identity.tokens import resolve_api_token
from fsrs_cards_api.shared.errors import ApiError


def get_context(request: Request) -> AppContext:
    return cast(AppContext, request.app.state.context)


ContextDep = Annotated[AppContext, Depends(get_context)]


def _unauthorized() -> ApiError:
    return ApiError(
        401,
        "unauthorized",
        "A valid bearer token is required.",
    )


def get_current_user(
    context: ContextDep,
    request: Request,
) -> UserId:
    """Resolve the local profile or a bearer token's user, then ensure defaults."""
    user_id: UserId | None
    if context.auth_mode == "local":
        if context.local_api_token:
            header = request.headers.get("Authorization", "")
            scheme, _, token = header.partition(" ")
            if scheme.lower() != "bearer" or not secrets.compare_digest(
                token.strip(), context.local_api_token
            ):
                raise _unauthorized()
        user_id = context.local_profile_id()
    else:
        header = request.headers.get("Authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise _unauthorized()
        with context.session_factory() as session:
            user_id = resolve_api_token(session, token.strip())
    if user_id is None:
        raise _unauthorized()
    context.content_service.ensure_defaults(user_id)
    return user_id


CurrentUserDep = Annotated[UserId, Depends(get_current_user)]
# Backwards-compatible name used by module routers; now auth-mode aware.
LocalUserDep = CurrentUserDep
