"""Scoped automation tokens for external assistants.

Only a SHA-256 hash is stored; the raw token is shown once at creation. These
tokens are deliberately separate from ordinary API/session tokens and from the
desktop launch token, and they can never approve a proposal.
"""

from __future__ import annotations

import hashlib
import secrets
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import (
    JSON,
    Column,
    ForeignKey,
    Index,
    String,
    Table,
    Uuid,
    insert,
    select,
    update,
)
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.database.models import users

TOKEN_PREFIX = "fsrs_at_"
SCOPE_READ = "read"
SCOPE_PROPOSE = "propose"
ALLOWED_SCOPES = frozenset({SCOPE_READ, SCOPE_PROPOSE})

automation_tokens = Table(
    "automation_tokens",
    metadata,
    Column("token_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("name", String(100), nullable=False),
    Column("token_prefix", String(16), nullable=False),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("scopes", String(64), nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("expires_at", UtcDateTime(), nullable=False),
    Column("last_used_at", UtcDateTime(), nullable=True),
    Column("revoked_at", UtcDateTime(), nullable=True),
    Index("ix_automation_tokens_user_created", "user_id", "created_at"),
)

automation_token_events = Table(
    "automation_token_events",
    metadata,
    Column("event_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column(
        "token_id",
        Uuid(as_uuid=True),
        ForeignKey("automation_tokens.token_id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("event", String(32), nullable=False),
    Column("endpoint", String(100), nullable=True),
    Column("detail", JSON(), nullable=True),
    Column("created_at", UtcDateTime(), nullable=False),
    Index(
        "ix_automation_events_token_created",
        "token_id",
        "created_at",
    ),
)


@dataclass(frozen=True, slots=True)
class AutomationPrincipal:
    user_id: UserId
    token_id: UUID
    name: str
    scopes: frozenset[str]


@dataclass(frozen=True, slots=True)
class AutomationTokenView:
    token_id: UUID
    name: str
    token_prefix: str
    scopes: tuple[str, ...]
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None
    revoked_at: datetime | None


def hash_automation_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def generate_automation_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


def _scope_text(scopes: Iterable[str]) -> str:
    return ",".join(sorted(set(scopes)))


def _scope_tuple(value: str) -> tuple[str, ...]:
    return tuple(sorted({part for part in value.split(",") if part}))


def _view(row: Any) -> AutomationTokenView:
    return AutomationTokenView(
        token_id=row.token_id,
        name=str(row.name),
        token_prefix=str(row.token_prefix),
        scopes=_scope_tuple(str(row.scopes)),
        created_at=row.created_at,
        expires_at=row.expires_at,
        last_used_at=row.last_used_at,
        revoked_at=row.revoked_at,
    )


def create_automation_token(
    session: Session,
    user_id: UserId,
    *,
    name: str,
    scopes: Iterable[str],
    now: datetime,
    expires_at: datetime,
) -> tuple[AutomationTokenView, str]:
    cleaned = sorted({scope for scope in scopes if scope in ALLOWED_SCOPES})
    if SCOPE_READ not in cleaned:
        raise ValueError("automation tokens must include the read scope")
    raw = generate_automation_token()
    token_id = uuid4()
    view = AutomationTokenView(
        token_id=token_id,
        name=name,
        token_prefix=raw[: len(TOKEN_PREFIX) + 6],
        scopes=tuple(cleaned),
        created_at=now,
        expires_at=expires_at,
        last_used_at=None,
        revoked_at=None,
    )
    session.execute(
        insert(automation_tokens).values(
            token_id=view.token_id,
            user_id=user_id,
            name=view.name,
            token_prefix=view.token_prefix,
            token_hash=hash_automation_token(raw),
            scopes=_scope_text(view.scopes),
            created_at=view.created_at,
            expires_at=view.expires_at,
            last_used_at=None,
            revoked_at=None,
        )
    )
    return view, raw


def list_automation_tokens(
    session: Session,
    user_id: UserId,
) -> tuple[AutomationTokenView, ...]:
    rows = session.execute(
        select(automation_tokens)
        .where(automation_tokens.c.user_id == user_id)
        .order_by(automation_tokens.c.created_at.desc())
    ).mappings().all()
    return tuple(_view(row) for row in rows)


def revoke_automation_token(
    session: Session,
    user_id: UserId,
    token_id: UUID,
    *,
    now: datetime,
) -> bool:
    result = session.execute(
        update(automation_tokens)
        .where(
            automation_tokens.c.user_id == user_id,
            automation_tokens.c.token_id == token_id,
            automation_tokens.c.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    return bool(getattr(result, "rowcount", 0))


def resolve_automation_token(
    session: Session,
    raw: str,
    *,
    now: datetime,
) -> AutomationPrincipal | None:
    row = session.execute(
        select(
            automation_tokens.c.token_id,
            automation_tokens.c.user_id,
            automation_tokens.c.name,
            automation_tokens.c.scopes,
        )
        .select_from(
            automation_tokens.join(
                users,
                automation_tokens.c.user_id == users.c.user_id,
            )
        )
        .where(
            automation_tokens.c.token_hash == hash_automation_token(raw),
            automation_tokens.c.revoked_at.is_(None),
            automation_tokens.c.expires_at > now,
            users.c.is_active.is_(True),
        )
    ).mappings().first()
    if row is None:
        return None
    session.execute(
        update(automation_tokens)
        .where(automation_tokens.c.token_id == row["token_id"])
        .values(last_used_at=now)
    )
    return AutomationPrincipal(
        user_id=UserId(row["user_id"]),
        token_id=row["token_id"],
        name=str(row["name"]),
        scopes=frozenset(_scope_tuple(str(row["scopes"]))),
    )


def record_automation_event(
    session: Session,
    *,
    user_id: UserId,
    token_id: UUID,
    event: str,
    now: datetime,
    endpoint: str | None = None,
    detail: dict[str, Any] | None = None,
) -> None:
    session.execute(
        insert(automation_token_events).values(
            event_id=uuid4(),
            user_id=user_id,
            token_id=token_id,
            event=event,
            endpoint=endpoint,
            detail=detail,
            created_at=now,
        )
    )
