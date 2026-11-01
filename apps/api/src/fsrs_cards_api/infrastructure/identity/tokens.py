"""API token hashing and lookup.

Only hashes are stored; the raw token is shown once by the management script.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import (
    Column,
    ForeignKey,
    String,
    Table,
    Uuid,
    insert,
    or_,
    select,
    update,
)
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.database.models import users

api_tokens = Table(
    "api_tokens",
    metadata,
    Column("token_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("label", String(100), nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("expires_at", UtcDateTime(), nullable=True),
    Column("revoked_at", UtcDateTime(), nullable=True),
)


@dataclass(frozen=True)
class ApiTokenPrincipal:
    """The authenticated user and the token used to prove it."""

    user_id: UserId
    token_id: UUID | None = None


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def create_api_token(
    session: Session,
    user_id: UserId,
    *,
    label: str,
    now: datetime,
    token: str | None = None,
    expires_at: datetime | None = None,
) -> tuple[UUID, str]:
    raw = token or generate_token()
    token_id = uuid4()
    session.execute(
        insert(api_tokens).values(
            token_id=token_id,
            user_id=user_id,
            token_hash=hash_token(raw),
            label=label,
            created_at=now,
            expires_at=expires_at,
            revoked_at=None,
        )
    )
    return token_id, raw


def resolve_api_token(
    session: Session,
    raw: str,
    *,
    now: datetime,
) -> ApiTokenPrincipal | None:
    row = session.execute(
        select(api_tokens.c.user_id, api_tokens.c.token_id)
        .select_from(
            api_tokens.join(users, api_tokens.c.user_id == users.c.user_id)
        )
        .where(
            api_tokens.c.token_hash == hash_token(raw),
            api_tokens.c.revoked_at.is_(None),
            or_(
                api_tokens.c.expires_at.is_(None),
                api_tokens.c.expires_at > now,
            ),
            users.c.is_active.is_(True),
        )
    ).one_or_none()
    if row is None:
        return None
    return ApiTokenPrincipal(user_id=UserId(row.user_id), token_id=row.token_id)


def revoke_api_token(
    session: Session,
    user_id: UserId,
    token_id: UUID,
    *,
    now: datetime,
) -> None:
    session.execute(
        update(api_tokens)
        .where(
            api_tokens.c.user_id == user_id,
            api_tokens.c.token_id == token_id,
        )
        .values(revoked_at=now)
    )


def revoke_all_tokens_for_user(
    session: Session,
    user_id: UserId,
    *,
    now: datetime,
) -> int:
    """Revoke every active token for a user; returns the number revoked."""
    result = session.execute(
        update(api_tokens)
        .where(
            api_tokens.c.user_id == user_id,
            api_tokens.c.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    return int(getattr(result, "rowcount", 0) or 0)
