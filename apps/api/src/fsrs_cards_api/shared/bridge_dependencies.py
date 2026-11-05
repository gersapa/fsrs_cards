"""Authentication and scope checks for the external assistant bridge.

Bridge endpoints accept only scoped automation tokens. Ordinary session tokens
and the desktop launch token are never accepted here, and the bridge surface
has no approval endpoint.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import HTTPAuthorizationCredentials

from fsrs_cards_api.infrastructure.assistant.automation_tokens import (
    SCOPE_READ,
    TOKEN_PREFIX,
    AutomationPrincipal,
)
from fsrs_cards_api.infrastructure.identity.rate_limit import RateLimitPolicy
from fsrs_cards_api.shared.dependencies import (
    ContextDep,
    bearer_scheme,
)
from fsrs_cards_api.shared.errors import ApiError

BRIDGE_RATE_LIMIT = RateLimitPolicy(max_attempts=120, window_seconds=60)


def _unauthorized() -> ApiError:
    return ApiError(
        401,
        "unauthorized",
        "A valid automation token is required.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_bridge_principal(
    context: ContextDep,
    request: Request,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Security(bearer_scheme),
    ],
) -> AutomationPrincipal:
    if credentials is None or not credentials.credentials.startswith(TOKEN_PREFIX):
        raise _unauthorized()
    principal = context.automation_token_service.authenticate(
        credentials.credentials,
        endpoint=request.url.path,
    )
    if principal is None:
        raise _unauthorized()
    context.content_service.ensure_defaults(principal.user_id)
    limit = context.rate_limiter.consume(
        [f"automation:{principal.token_id}"],
        BRIDGE_RATE_LIMIT,
    )
    if not limit.allowed:
        context.automation_token_service.audit(
            principal,
            "denied",
            endpoint=request.url.path,
            detail={"reason": "rate_limit"},
        )
        raise ApiError(
            429,
            "rate_limited",
            "The automation token is making too many requests.",
            headers={"Retry-After": str(limit.retry_after_seconds)},
        )
    return principal


BridgePrincipalDep = Annotated[
    AutomationPrincipal,
    Depends(get_bridge_principal),
]


def require_bridge_scope(
    scope: str,
) -> Callable[..., AutomationPrincipal]:
    def dependency(
        context: ContextDep,
        request: Request,
        principal: BridgePrincipalDep,
    ) -> AutomationPrincipal:
        """Require one scope and audit a denial."""
        if scope not in principal.scopes:
            context.automation_token_service.audit(
                principal,
                "denied",
                endpoint=request.url.path,
                detail={"reason": "scope", "required": scope},
            )
            raise ApiError(
                403,
                "insufficient_scope",
                f"This token does not grant the {scope!r} scope.",
            )
        return principal

    return dependency


BridgeReadDep = Annotated[
    AutomationPrincipal,
    Depends(require_bridge_scope(SCOPE_READ)),
]
BridgeProposeDep = Annotated[
    AutomationPrincipal,
    Depends(require_bridge_scope("propose")),
]
