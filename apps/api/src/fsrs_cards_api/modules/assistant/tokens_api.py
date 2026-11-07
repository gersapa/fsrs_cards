"""Management API for scoped automation tokens.

These endpoints use the ordinary user session/launch token. Automation tokens
themselves cannot call this router because only the bridge accepts them.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, Field

from fsrs_cards_api.infrastructure.assistant.automation_tokens import (
    AutomationTokenView,
)
from fsrs_cards_api.modules.assistant.automation_service import (
    AutomationTokenService,
)
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/automation-tokens", tags=["assistant"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> AutomationTokenService:
    return context.automation_token_service


ServiceDep = Annotated[AutomationTokenService, Depends(_service)]


def _default_scopes() -> list[Literal["read", "propose"]]:
    return ["read"]


class AutomationTokenCreateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    scopes: list[Literal["read", "propose"]] = Field(
        default_factory=_default_scopes,
        min_length=1,
        max_length=2,
    )
    expires_in_hours: int = Field(default=24, ge=1, le=720)


class AutomationTokenOut(BaseModel):
    token_id: UUID
    name: str
    token_prefix: str
    scopes: list[str]
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None
    revoked_at: datetime | None


class AutomationTokenCreatedOut(AutomationTokenOut):
    token: str


def _token_out(token: AutomationTokenView) -> AutomationTokenOut:
    return AutomationTokenOut(
        token_id=token.token_id,
        name=token.name,
        token_prefix=token.token_prefix,
        scopes=list(token.scopes),
        created_at=token.created_at,
        expires_at=token.expires_at,
        last_used_at=token.last_used_at,
        revoked_at=token.revoked_at,
    )


@router.post(
    "",
    response_model=AutomationTokenCreatedOut,
    status_code=status.HTTP_201_CREATED,
)
def create_token(
    body: AutomationTokenCreateSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> AutomationTokenCreatedOut:
    view, raw = service.create(
        user_id,
        name=body.name,
        scopes=body.scopes,
        expires_in_hours=body.expires_in_hours,
    )
    return AutomationTokenCreatedOut(
        **_token_out(view).model_dump(),
        token=raw,
    )


@router.get("", response_model=list[AutomationTokenOut])
def list_tokens(
    user_id: UserDep,
    service: ServiceDep,
) -> list[AutomationTokenOut]:
    return [_token_out(token) for token in service.list(user_id)]


@router.delete("/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_token(
    token_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
) -> Response:
    service.revoke(user_id, token_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
