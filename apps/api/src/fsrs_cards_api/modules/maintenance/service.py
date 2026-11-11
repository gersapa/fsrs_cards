"""Backup preferences, snapshots, and portable copies for a local library.

The service owns the small amount of policy the HTTP layer should not know:
which folder and retention apply to a profile, and how a user-chosen folder is
validated before it is stored.
"""

from __future__ import annotations

import logging
import os
import tempfile
from pathlib import Path

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.backup.service import (
    BackupEntry,
    BackupInspection,
    BackupService,
)
from fsrs_cards_api.infrastructure.backup.settings_repository import (
    SqlBackupSettingsRepository,
)
from fsrs_cards_api.modules.maintenance.errors import InvalidBackupRequest
from fsrs_cards_api.modules.maintenance.settings import (
    DEFAULT_BACKUP_SETTINGS,
    DEFAULT_DAILY_COUNT,
    DEFAULT_MONTHLY_COUNT,
    DEFAULT_RECENT_COUNT,
    DEFAULT_WEEKLY_COUNT,
    MAX_AUTO_INTERVAL_MINUTES,
    MAX_DAILY_COUNT,
    MAX_MONTHLY_COUNT,
    MAX_RECENT_COUNT,
    MAX_WEEKLY_COUNT,
    MIN_AUTO_INTERVAL_MINUTES,
    MIN_RECENT_COUNT,
    BackupSettings,
)

logger = logging.getLogger(__name__)


class MaintenanceService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
        backup_service: BackupService | None,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._backup_service = backup_service

    @property
    def supported(self) -> bool:
        return self._backup_service is not None

    def require_backup_service(self) -> BackupService:
        if self._backup_service is None:
            raise InvalidBackupRequest(
                "Backups are available only for desktop SQLite libraries."
            )
        return self._backup_service

    def settings_for(self, user_id: UserId) -> BackupSettings:
        with self._session_factory() as session:
            stored = SqlBackupSettingsRepository(session).get_for_user(user_id)
        if stored is None:
            return DEFAULT_BACKUP_SETTINGS
        directory = stored.directory
        if directory is not None and not Path(directory).is_absolute():
            logger.warning(
                "Ignoring the relative backup folder %s; using the default.",
                directory,
            )
            directory = None
        return BackupSettings(
            directory=directory,
            auto_interval_minutes=self._clamped(
                stored.auto_interval_minutes,
                MIN_AUTO_INTERVAL_MINUTES,
                MAX_AUTO_INTERVAL_MINUTES,
                30,
            ),
            recent_count=self._clamped(
                stored.recent_count,
                MIN_RECENT_COUNT,
                MAX_RECENT_COUNT,
                DEFAULT_RECENT_COUNT,
            ),
            daily_count=self._clamped(
                stored.daily_count,
                0,
                MAX_DAILY_COUNT,
                DEFAULT_DAILY_COUNT,
            ),
            weekly_count=self._clamped(
                stored.weekly_count,
                0,
                MAX_WEEKLY_COUNT,
                DEFAULT_WEEKLY_COUNT,
            ),
            monthly_count=self._clamped(
                stored.monthly_count,
                0,
                MAX_MONTHLY_COUNT,
                DEFAULT_MONTHLY_COUNT,
            ),
        )

    @staticmethod
    def _clamped(value: int, low: int, high: int, default: int) -> int:
        return value if low <= value <= high else default

    def effective_directory(self, settings: BackupSettings) -> Path:
        service = self.require_backup_service()
        if settings.directory is None:
            return service.backup_dir
        candidate = Path(settings.directory).expanduser()
        if not candidate.is_absolute():
            logger.warning(
                "Ignoring the relative backup folder %s; using the default.",
                settings.directory,
            )
            return service.backup_dir
        return candidate

    def directory_available(self, settings: BackupSettings) -> bool:
        if settings.directory is None:
            # The default folder is created on the next snapshot; a missing
            # folder is not a problem to report.
            return True
        try:
            return self.effective_directory(settings).is_dir()
        except OSError:
            return False

    def update_settings(
        self,
        user_id: UserId,
        *,
        directory: str | None,
        auto_interval_minutes: int,
        recent_count: int,
        daily_count: int,
        weekly_count: int,
        monthly_count: int,
    ) -> tuple[BackupSettings, int]:
        self.require_backup_service()
        normalized = BackupSettings(
            directory=self._normalize_directory(directory),
            auto_interval_minutes=self._normalize_interval(
                auto_interval_minutes
            ),
            recent_count=self._normalize_count(
                recent_count,
                "recent",
                MIN_RECENT_COUNT,
                MAX_RECENT_COUNT,
            ),
            daily_count=self._normalize_count(
                daily_count, "daily", 0, MAX_DAILY_COUNT
            ),
            weekly_count=self._normalize_count(
                weekly_count, "weekly", 0, MAX_WEEKLY_COUNT
            ),
            monthly_count=self._normalize_count(
                monthly_count, "monthly", 0, MAX_MONTHLY_COUNT
            ),
        )
        with self._session_factory() as session:
            SqlBackupSettingsRepository(session).upsert_for_user(
                user_id,
                normalized,
                updated_at=self._clock.now_utc(),
            )
            session.commit()
        pruned = self.require_backup_service().prune_automatic(
            normalized,
            backup_dir=self.effective_directory(normalized),
        )
        return normalized, len(pruned)

    def list_backups(
        self, user_id: UserId
    ) -> tuple[
        list[BackupEntry],
        Path,
        BackupSettings,
        int,
        dict[str, tuple[str, ...]],
    ]:
        settings = self.settings_for(user_id)
        directory = self.effective_directory(settings)
        service = self.require_backup_service()
        entries = service.list_backups(backup_dir=directory)
        return (
            entries,
            directory,
            settings,
            service.disk_usage(backup_dir=directory),
            service.tier_map(entries, settings),
        )

    def create(self, user_id: UserId, reason: str) -> BackupEntry:
        settings = self.settings_for(user_id)
        return self.require_backup_service().create(
            reason,
            backup_dir=self.effective_directory(settings),
        )

    def ensure_automatic(self, user_id: UserId) -> BackupEntry | None:
        """Create an automatic snapshot when due; never raise."""
        settings = self.settings_for(user_id)
        service = self.require_backup_service()
        directory = self.effective_directory(settings)
        try:
            return service.ensure_automatic(settings, backup_dir=directory)
        except InvalidBackupRequest:
            if settings.directory is None:
                logger.warning(
                    "Automatic library backup failed; continuing.",
                    exc_info=True,
                )
                return None
            logger.warning(
                "The configured backup folder is unavailable; using the "
                "library-adjacent folder for this automatic backup.",
                exc_info=True,
            )
            try:
                return service.ensure_automatic(settings)
            except Exception:
                logger.warning(
                    "Automatic library backup failed; continuing.",
                    exc_info=True,
                )
                return None
        except Exception:
            logger.warning(
                "Automatic library backup failed; continuing.",
                exc_info=True,
            )
            return None

    def export(
        self,
        destination: str,
        *,
        overwrite: bool,
    ) -> BackupEntry:
        return self.require_backup_service().export(
            destination,
            overwrite=overwrite,
        )

    def inspect(self, path: str) -> BackupInspection:
        return self.require_backup_service().inspect(path)

    # -- validation --------------------------------------------------------

    @staticmethod
    def _normalize_interval(value: int) -> int:
        if not MIN_AUTO_INTERVAL_MINUTES <= value <= MAX_AUTO_INTERVAL_MINUTES:
            raise InvalidBackupRequest(
                "the automatic backup interval must be between "
                f"{MIN_AUTO_INTERVAL_MINUTES} and "
                f"{MAX_AUTO_INTERVAL_MINUTES} minutes"
            )
        return value

    @staticmethod
    def _normalize_count(value: int, label: str, low: int, high: int) -> int:
        if not low <= value <= high:
            raise InvalidBackupRequest(
                f"the {label} backup count must be between {low} and {high}"
            )
        return value

    @staticmethod
    def _normalize_directory(directory: str | None) -> str | None:
        if directory is None:
            return None
        cleaned = directory.strip()
        if not cleaned:
            return None
        candidate = Path(cleaned).expanduser()
        if not candidate.is_absolute():
            raise InvalidBackupRequest("choose an absolute backup folder")
        if candidate.exists() and not candidate.is_dir():
            raise InvalidBackupRequest("the backup folder is not a folder")
        try:
            candidate.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise InvalidBackupRequest(
                f"the backup folder is not usable: {exc}"
            ) from exc
        try:
            handle, probe = tempfile.mkstemp(
                dir=candidate,
                prefix=".fsrs-cards-write-",
                suffix=".tmp",
            )
            os.close(handle)
        except OSError as exc:
            raise InvalidBackupRequest(
                f"the backup folder is not writable: {exc}"
            ) from exc
        try:
            Path(probe).unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not remove the write probe %s", probe)
        return str(candidate.resolve())
