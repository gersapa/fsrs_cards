"""User records and credential persistence for hosted accounts."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.database.models import users


@dataclass(frozen=True)
class UserRecord:
    user_id: UserId
    display_name: str
    email: str | None
    password_hash: str | None
    is_active: bool
    is_local: bool


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _record(row: Any) -> UserRecord:
    return UserRecord(
        user_id=UserId(row.user_id),
        display_name=row.display_name,
        email=row.email,
        password_hash=row.password_hash,
        is_active=bool(row.is_active),
        is_local=bool(row.is_local),
    )


def find_user_by_email(session: Session, email: str) -> UserRecord | None:
    row = session.execute(
        select(
            users.c.user_id,
            users.c.display_name,
            users.c.email,
            users.c.password_hash,
            users.c.is_active,
            users.c.is_local,
        ).where(users.c.email == email)
    ).one_or_none()
    return _record(row) if row is not None else None


def find_user_by_id(session: Session, user_id: UserId) -> UserRecord | None:
    row = session.execute(
        select(
            users.c.user_id,
            users.c.display_name,
            users.c.email,
            users.c.password_hash,
            users.c.is_active,
            users.c.is_local,
        ).where(users.c.user_id == user_id)
    ).one_or_none()
    return _record(row) if row is not None else None


def insert_user(
    session: Session,
    *,
    user_id: UserId,
    display_name: str,
    email: str,
    password_hash: str,
    now: datetime,
) -> None:
    session.execute(
        insert(users).values(
            user_id=user_id,
            display_name=display_name,
            is_local=False,
            email=email,
            password_hash=password_hash,
            is_active=True,
            created_at=now,
            updated_at=now,
        )
    )


def update_password_hash(
    session: Session,
    user_id: UserId,
    password_hash: str | None,
    *,
    now: datetime,
) -> None:
    session.execute(
        update(users)
        .where(users.c.user_id == user_id)
        .values(password_hash=password_hash, updated_at=now)
    )


def update_display_name(
    session: Session,
    user_id: UserId,
    display_name: str,
    *,
    now: datetime,
) -> None:
    session.execute(
        update(users)
        .where(users.c.user_id == user_id)
        .values(display_name=display_name, updated_at=now)
    )
