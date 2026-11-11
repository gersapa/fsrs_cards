"""The single local profile that owns every row in a v1 library.

v1 has no login, but every table is user-scoped (ADR 0002). The composition root
resolves the local profile once and later modules reuse that ID. The row is
created lazily on first use so importing the application never touches the
database.
"""

from __future__ import annotations

import threading
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.passwords import (
    hash_password,
    validate_password_strength,
    verify_password,
)
from fsrs_cards_api.infrastructure.identity.users import (
    update_display_name,
    update_password_hash,
)
from fsrs_cards_api.shared.errors import ApiError

LOCAL_DISPLAY_NAME = "Local user"
LOCAL_PASSWORD_MIN_LENGTH = 8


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
    display_name: str = LOCAL_DISPLAY_NAME,
) -> UserId:
    """Return the local profile ID, creating the single row if needed.

    ``display_name`` lets a desktop profile folder name its local user. It is
    applied on insert, and once to an existing row that still carries the
    placeholder name, so upgrading the old library renames it to ``Default``.
    """
    name = display_name.strip()[:200] or LOCAL_DISPLAY_NAME
    with session_factory() as session:
        existing = find_local_profile_id(session)
        if existing is not None:
            if name != LOCAL_DISPLAY_NAME:
                session.execute(
                    update(users)
                    .where(
                        users.c.user_id == existing,
                        users.c.display_name == LOCAL_DISPLAY_NAME,
                    )
                    .values(display_name=name, updated_at=now)
                )
                session.commit()
            return existing

        user_id = UserId(uuid4())
        try:
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=name,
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


@dataclass(frozen=True)
class LocalProfileStatus:
    user_id: UserId
    display_name: str
    locked: bool
    has_password: bool


class LocalProfileLock:
    """Process-local lock state for the desktop profile.

    The row still lives in the library; this object only decides whether the
    current API process has been unlocked. A password hash in ``users`` starts
    the process locked, so every app start (and every profile switch restart)
    shows the lock screen.
    """

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        now: Callable[[], datetime],
        display_name: str | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._now = now
        self._display_name = (display_name or LOCAL_DISPLAY_NAME).strip()[:200]
        self._mutex = threading.RLock()
        self._user_id: UserId | None = None
        self._unlocked = False
        self._initialized = False

    def _ensure(self) -> UserId:
        with self._mutex:
            if self._initialized and self._user_id is not None:
                return self._user_id
            user_id = ensure_local_profile(
                self._session_factory,
                now=self._now(),
                display_name=self._display_name,
            )
            password_hash = self._read_password_hash(user_id)
            self._user_id = user_id
            self._unlocked = password_hash is None
            self._initialized = True
            return user_id

    def user_id(self) -> UserId:
        return self._ensure()

    def is_unlocked(self) -> bool:
        self._ensure()
        with self._mutex:
            return self._unlocked

    def require_unlocked(self) -> None:
        if not self.is_unlocked():
            raise ApiError(
                423,
                "profile_locked",
                "This profile is locked. Enter its password to continue.",
            )

    def check_password(self, password: str | None) -> None:
        """Require the current password when the profile has one."""
        self.require_unlocked()
        user_id = self._ensure()
        password_hash = self._read_password_hash(user_id)
        if password_hash is not None and not (
            password and verify_password(password, password_hash)
        ):
            raise ApiError(
                403,
                "invalid_password",
                "The current password is not correct.",
            )

    def status(self) -> LocalProfileStatus:
        user_id = self._ensure()
        with self._session_factory() as session:
            row = session.execute(
                select(users.c.display_name, users.c.password_hash).where(
                    users.c.user_id == user_id
                )
            ).one_or_none()
        display_name = (
            str(row.display_name)
            if row is not None and row.display_name
            else LOCAL_DISPLAY_NAME
        )
        has_password = row is not None and row.password_hash is not None
        with self._mutex:
            return LocalProfileStatus(
                user_id=user_id,
                display_name=display_name,
                locked=not self._unlocked,
                has_password=has_password,
            )

    def unlock(self, password: str) -> None:
        user_id = self._ensure()
        password_hash = self._read_password_hash(user_id)
        if password_hash is None:
            self._set_unlocked(True)
            return
        if not verify_password(password, password_hash):
            raise ApiError(401, "invalid_password", "That password is not correct.")
        self._set_unlocked(True)

    def set_password(
        self,
        *,
        current_password: str | None,
        new_password: str,
    ) -> None:
        self.require_unlocked()
        user_id = self._ensure()
        password_hash = self._read_password_hash(user_id)
        if password_hash is not None and not (
            current_password and verify_password(current_password, password_hash)
        ):
            raise ApiError(
                403,
                "invalid_password",
                "The current password is not correct.",
            )
        try:
            validate_password_strength(new_password, LOCAL_PASSWORD_MIN_LENGTH)
        except ValueError as exc:
            raise ApiError(422, "weak_password", str(exc)) from exc
        with self._session_factory() as session:
            update_password_hash(
                session,
                user_id,
                hash_password(new_password),
                now=self._now(),
            )
            session.commit()
        self._set_unlocked(True)

    def remove_password(self, *, current_password: str) -> None:
        self.require_unlocked()
        user_id = self._ensure()
        password_hash = self._read_password_hash(user_id)
        if password_hash is None:
            raise ApiError(
                409,
                "password_not_set",
                "This profile does not have a password.",
            )
        if not verify_password(current_password, password_hash):
            raise ApiError(
                403,
                "invalid_password",
                "The current password is not correct.",
            )
        with self._session_factory() as session:
            update_password_hash(session, user_id, None, now=self._now())
            session.commit()
        self._set_unlocked(True)

    def rename(self, *, name: str, current_password: str | None) -> None:
        self.require_unlocked()
        name = name.strip()
        if not name:
            raise ApiError(422, "invalid_profile_name", "Enter a profile name.")
        if len(name) > 200:
            raise ApiError(
                422,
                "invalid_profile_name",
                "Profile names can be at most 200 characters.",
            )
        if any(unicodedata.category(character) == "Cc" for character in name):
            raise ApiError(
                422,
                "invalid_profile_name",
                "Profile names cannot contain control characters.",
            )
        user_id = self._ensure()
        password_hash = self._read_password_hash(user_id)
        if password_hash is not None and not (
            current_password and verify_password(current_password, password_hash)
        ):
            raise ApiError(
                403,
                "invalid_password",
                "The current password is not correct.",
            )
        with self._session_factory() as session:
            update_display_name(session, user_id, name, now=self._now())
            session.commit()

    def _read_password_hash(self, user_id: UserId) -> str | None:
        with self._session_factory() as session:
            return session.execute(
                select(users.c.password_hash).where(users.c.user_id == user_id)
            ).scalar_one_or_none()

    def _set_unlocked(self, value: bool) -> None:
        with self._mutex:
            self._unlocked = value
