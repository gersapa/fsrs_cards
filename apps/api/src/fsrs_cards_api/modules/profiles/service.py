"""Local profile lock operations.

The backend holds the unlocked flag for its single active profile. The password
hash and display name live in that profile's own library, so switching or
restarting always re-checks the library.
"""

from __future__ import annotations

import json
import logging
import os
import secrets
from dataclasses import dataclass
from pathlib import Path

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.identity.rate_limit import RateLimitPolicy
from fsrs_cards_api.infrastructure.local_profile import (
    LOCAL_PASSWORD_MIN_LENGTH,
    LocalProfileStatus,
)
from fsrs_cards_api.modules.maintenance.errors import BackupError
from fsrs_cards_api.shared.errors import ApiError

logger = logging.getLogger(__name__)

UNLOCK_POLICY = RateLimitPolicy(max_attempts=10, window_seconds=900)
DELETE_AUTHORIZATION_SECONDS = 300


@dataclass(frozen=True)
class ProfileStatus:
    user_id: UserId
    display_name: str
    locked: bool
    has_password: bool
    password_min_length: int = LOCAL_PASSWORD_MIN_LENGTH


@dataclass(frozen=True)
class ProfileDeleteAuthorization:
    token: str
    backup_path: str
    expires_at_unix: int


class ProfileService:
    def __init__(self, context: AppContext) -> None:
        self._context = context
        self._lock = context.local_profile_lock
        self._limiter = context.rate_limiter

    def status(self) -> ProfileStatus:
        return self._status(self._lock.status())

    def unlock(self, password: str, *, client_ip: str) -> ProfileStatus:
        user_id = self._lock.user_id()
        self._limit(
            [
                f"profile-unlock:{client_ip}:{user_id}",
                f"profile-unlock:{client_ip}",
            ]
        )
        self._lock.unlock(password)
        return self.status()

    def set_password(
        self,
        *,
        current_password: str | None,
        new_password: str,
    ) -> ProfileStatus:
        self._lock.set_password(
            current_password=current_password,
            new_password=new_password,
        )
        return self.status()

    def remove_password(self, *, current_password: str) -> ProfileStatus:
        self._lock.remove_password(current_password=current_password)
        return self.status()

    def rename(self, *, name: str, current_password: str | None) -> ProfileStatus:
        self._lock.rename(name=name, current_password=current_password)
        return self.status()

    def prepare_delete(self, password: str | None) -> ProfileDeleteAuthorization:
        """Write the final portable archive and authorize the folder removal.

        The archive lives outside the profile, so deleting the folder cannot
        delete its own recovery copy.
        """
        self._lock.check_password(password)
        context = self._context
        library_file = context.library_file
        archive_dir = context.profile_archive_dir
        if not library_file or archive_dir is None:
            raise ApiError(
                409,
                "archive_unavailable",
                "The final profile archive folder is not configured.",
            )
        library = Path(library_file).expanduser().resolve()
        profile_dir = library.parent
        if not library.is_file():
            raise ApiError(409, "library_missing", "The profile library is missing.")
        try:
            archive_dir.relative_to(profile_dir)
        except ValueError:
            pass
        else:
            raise ApiError(
                409,
                "archive_unavailable",
                "The final profile archive folder cannot be inside the profile.",
            )
        try:
            archive_dir.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            logger.exception("could not create the final archive folder")
            raise ApiError(
                500,
                "backup_failed",
                "Could not create the final archive folder.",
            ) from exc

        now = context.clock.now_utc()
        stamp = now.strftime("%Y%m%d-%H%M%S")
        user_id = self._lock.user_id()
        destination = archive_dir / f"profile-{user_id}-{stamp}"
        suffix = 1
        while destination.exists():
            suffix += 1
            destination = archive_dir / f"profile-{user_id}-{stamp}-{suffix}"
        service = context.maintenance_service
        if not service.supported:
            raise ApiError(
                409,
                "backup_unsupported",
                "The final profile archive requires a desktop SQLite library.",
            )
        try:
            # A deletion archive is not the user's external backup: use the
            # no-reminder export path, not export_for_user().
            entry = service.export(str(destination), overwrite=False)
        except BackupError as exc:
            logger.exception("the final profile archive export failed")
            raise ApiError(
                500,
                "backup_failed",
                "The final profile archive could not be written.",
            ) from exc

        token = secrets.token_hex(32)
        expires_at = int(now.timestamp()) + DELETE_AUTHORIZATION_SECONDS
        authorization = {
            "version": 1,
            "token": token,
            "expires_at_unix": expires_at,
            "archive_path": str(entry.path),
            "user_id": str(user_id),
        }
        target = profile_dir / ".delete-authorization.json"
        temp = profile_dir / ".delete-authorization.json.tmp"
        try:
            temp.write_text(json.dumps(authorization), encoding="utf-8")
            os.replace(temp, target)
        except OSError as exc:
            raise ApiError(
                500,
                "backup_failed",
                f"Could not write the delete authorization: {exc}",
            ) from exc
        return ProfileDeleteAuthorization(
            token=token,
            backup_path=str(entry.path),
            expires_at_unix=expires_at,
        )

    def _limit(self, keys: list[str]) -> None:
        result = self._limiter.consume(keys, UNLOCK_POLICY)
        if result.allowed:
            return
        raise ApiError(
            429,
            "rate_limited",
            "Too many attempts. Try again later.",
            details={"retry_after_seconds": result.retry_after_seconds},
            headers={"Retry-After": str(result.retry_after_seconds)},
        )

    def _status(self, status: LocalProfileStatus) -> ProfileStatus:
        return ProfileStatus(
            user_id=status.user_id,
            display_name=status.display_name,
            locked=status.locked,
            has_password=status.has_password,
        )
