"""The single local profile that owns every row in a v1 library.

v1 has no login, but every table is user-scoped (ADR 0002). The composition root
resolves the local profile once and later modules reuse that ID. The row is
created lazily on first use so importing the application never touches the
database.
"""

from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.models import users

LOCAL_DISPLAY_NAME = "Local user"


def find_local_profile_id(session: Session) -> UserId | None:
    """Return the local profile ID, or ``None`` when the library has none yet."""
    row = session.execute(
        select(users.c.user_id)
        .where(users.c.is_local.is_(True))
        .order_by(users.c.created_at)
        .limit(1)
    ).scalar_one_or_none()
    return UserId(row) if row is not None else None


def ensure_local_profile(
    session_factory: sessionmaker[Session],
    *,
    now: datetime,
) -> UserId:
    """Return the local profile ID, creating the single row if needed."""
    with session_factory() as session:
        existing = find_local_profile_id(session)
        if existing is not None:
            return existing

        user_id = UserId(uuid4())
        try:
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=LOCAL_DISPLAY_NAME,
                    is_local=True,
                    created_at=now,
                    updated_at=now,
                )
            )
            session.commit()
        except IntegrityError:
            # A concurrent bootstrap may have inserted the row first.
            session.rollback()
            existing = find_local_profile_id(session)
            if existing is None:
                raise
            return existing
        return user_id
