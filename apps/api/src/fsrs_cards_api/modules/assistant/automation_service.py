"""Management and authentication of scoped automation tokens."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import timedelta
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.assistant.automation_tokens import (
    SCOPE_PROPOSE,
    SCOPE_READ,
    AutomationPrincipal,
    AutomationTokenView,
    automation_tokens,
    create_automation_token,
    list_automation_tokens,
    record_automation_event,
    resolve_automation_token,
    revoke_automation_token,
)

from .errors import (
    AutomationTokenLimit,
    AutomationTokenNotFound,
    AutomationTokenScopeError,
)

MAX_ACTIVE_TOKENS = 20
MIN_EXPIRY_HOURS = 1
MAX_EXPIRY_HOURS = 720


class AutomationTokenService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock

    def create(
        self,
        user_id: UserId,
        *,
        name: str,
        scopes: Iterable[str],
        expires_in_hours: int,
    ) -> tuple[AutomationTokenView, str]:
        requested = {scope for scope in scopes}
        if SCOPE_READ not in requested:
            raise AutomationTokenScopeError(
                "automation tokens must include the read scope"
            )
        if SCOPE_PROPOSE in requested:
            requested.add(SCOPE_READ)
        if not requested <= {SCOPE_READ, SCOPE_PROPOSE}:
            raise AutomationTokenScopeError("unknown automation token scope")
        if not MIN_EXPIRY_HOURS <= expires_in_hours <= MAX_EXPIRY_HOURS:
            raise AutomationTokenScopeError(
                f"expiry must be {MIN_EXPIRY_HOURS} to {MAX_EXPIRY_HOURS} hours"
            )
        now = self._clock.now_utc()
        with self._session_factory() as session:
            active = session.execute(
                select(func.count())
                .select_from(automation_tokens)
                .where(
                    automation_tokens.c.user_id == user_id,
                    automation_tokens.c.revoked_at.is_(None),
                    automation_tokens.c.expires_at > now,
                )
            ).scalar_one()
            if int(active) >= MAX_ACTIVE_TOKENS:
                raise AutomationTokenLimit(
                    f"at most {MAX_ACTIVE_TOKENS} active automation tokens"
                )
            view, raw = create_automation_token(
                session,
                user_id,
                name=name.strip()[:100] or "External assistant",
                scopes=requested,
                now=now,
                expires_at=now + timedelta(hours=expires_in_hours),
            )
            record_automation_event(
                session,
                user_id=user_id,
                token_id=view.token_id,
                event="created",
                now=now,
                detail={"scopes": list(view.scopes)},
            )
            session.commit()
            return view, raw

    def list(self, user_id: UserId) -> tuple[AutomationTokenView, ...]:
        with self._session_factory() as session:
            return list_automation_tokens(session, user_id)

    def revoke(self, user_id: UserId, token_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            revoked = revoke_automation_token(
                session,
                user_id,
                token_id,
                now=now,
            )
            if not revoked:
                raise AutomationTokenNotFound(token_id)
            record_automation_event(
                session,
                user_id=user_id,
                token_id=token_id,
                event="revoked",
                now=now,
            )
            session.commit()

    def authenticate(
        self,
        raw: str,
        *,
        endpoint: str,
    ) -> AutomationPrincipal | None:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            principal = resolve_automation_token(session, raw, now=now)
            if principal is None:
                return None
            record_automation_event(
                session,
                user_id=principal.user_id,
                token_id=principal.token_id,
                event="call",
                now=now,
                endpoint=endpoint,
            )
            session.commit()
            return principal

    def audit(
        self,
        principal: AutomationPrincipal,
        event: str,
        *,
        endpoint: str,
        detail: dict[str, object] | None = None,
    ) -> None:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            record_automation_event(
                session,
                user_id=principal.user_id,
                token_id=principal.token_id,
                event=event,
                now=now,
                endpoint=endpoint,
                detail=detail,
            )
            session.commit()


__all__ = ["AutomationTokenService", "MAX_ACTIVE_TOKENS"]
