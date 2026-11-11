"""Backup preferences, snapshots, and portable copies for a local library.

The service owns the small amount of policy the HTTP layer should not know:
which folder and retention apply to a profile, and how a user-chosen folder is
validated before it is stored.
"""

from __future__ import annotations

import logging
import os
import tempfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.backup.reminder_repository import (
    SqlExternalBackupReminderRepository,
)
from fsrs_cards_api.infrastructure.backup.service import (
    BackupEntry,
    BackupInspection,
    BackupService,
)
from fsrs_cards_api.infrastructure.backup.settings_repository import (
    SqlBackupSettingsRepository,
)
from fsrs_cards_api.modules.maintenance.errors import InvalidBackupRequest
from fsrs_cards_api.modules.maintenance.reminder import (
    ReminderState,
    compute_reminder_state,
    snooze_until,
)
from fsrs_cards_api.modules.maintenance.settings import (
    DEFAULT_BACKUP_SETTINGS,
    DEFAULT_DAILY_COUNT,
    DEFAULT_EXTERNAL_REMINDER_AMOUNT,
    DEFAULT_EXTERNAL_REMINDER_UNIT,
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
    REMINDER_AMOUNT_RANGES,
    REMINDER_UNITS,
    BackupSettings,
    ExternalReminderSettings,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class ExternalReminderSnapshot:
    settings: ExternalReminderSettings
    state: ReminderState
    default_directory_available: bool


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

    # -- external backup reminder -----------------------------------------

    def reminder_state_for(self, user_id: UserId) -> ExternalReminderSnapshot:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            stored = SqlExternalBackupReminderRepository(
                session
            ).ensure_for_user(user_id, now)
            session.commit()
        settings = self._normalize_reminder(stored)
        return ExternalReminderSnapshot(
            settings=settings,
            state=compute_reminder_state(settings, now),
            default_directory_available=self._external_directory_available(
                settings.default_directory
            ),
        )

    def update_reminder(
        self,
        user_id: UserId,
        *,
        enabled: bool | None = None,
        amount: int | None = None,
        unit: str | None = None,
        default_directory: str | None = None,
        set_default_directory: bool = False,
    ) -> ExternalReminderSnapshot:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            repository = SqlExternalBackupReminderRepository(session)
            current = repository.ensure_for_user(user_id, now)
            merged_unit = unit if unit is not None else current.unit
            merged_amount = amount if amount is not None else current.amount
            self._validate_reminder_interval(merged_amount, merged_unit)
            normalized_directory = current.default_directory
            if set_default_directory:
                normalized_directory = self._normalize_external_directory(
                    default_directory
                )
            enabled_changed = enabled is not None and enabled != current.enabled
            cadence_changed = (
                merged_amount != current.amount or merged_unit != current.unit
            )
            repository.update_for_user(
                user_id,
                enabled=enabled,
                amount=merged_amount,
                unit=merged_unit,
                default_directory=normalized_directory,
                set_default_directory=set_default_directory,
                updated_at=now,
            )
            if enabled is False or enabled_changed or cadence_changed:
                repository.clear_snooze(user_id, now)
            session.commit()
        return self.reminder_state_for(user_id)

    def snooze_reminder(self, user_id: UserId) -> ExternalReminderSnapshot:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            repository = SqlExternalBackupReminderRepository(session)
            stored = repository.ensure_for_user(user_id, now)
            settings = self._normalize_reminder(stored)
            if settings.enabled:
                repository.snooze_until(
                    user_id,
                    snooze_until(settings, now),
                    now,
                )
            session.commit()
        return self.reminder_state_for(user_id)

    def record_external_export(
        self,
        user_id: UserId,
        exported_at: datetime,
    ) -> None:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            SqlExternalBackupReminderRepository(session).record_external_export(
                user_id, exported_at, now
            )
            session.commit()

    def export_for_user(
        self,
        user_id: UserId,
        destination: str,
        *,
        overwrite: bool,
        dated: bool = False,
    ) -> BackupEntry:
        entry = self.export(destination, overwrite=overwrite, dated=dated)
        try:
            self.record_external_export(user_id, entry.created_at)
        except Exception:
            logger.warning(
                "External backup was written but the reminder timer could not "
                "be updated.",
                exc_info=True,
            )
        return entry

    @staticmethod
    def _validate_reminder_interval(amount: int, unit: str) -> None:
        if unit not in REMINDER_UNITS:
            raise InvalidBackupRequest("choose a valid reminder interval unit")
        low, high = REMINDER_AMOUNT_RANGES[unit]
        if not low <= amount <= high:
            raise InvalidBackupRequest(
                f"the reminder interval must be between {low} and {high} {unit}"
            )

    @staticmethod
    def _normalize_reminder(
        stored: ExternalReminderSettings,
    ) -> ExternalReminderSettings:
        unit = (
            stored.unit
            if stored.unit in REMINDER_UNITS
            else DEFAULT_EXTERNAL_REMINDER_UNIT
        )
        low, high = REMINDER_AMOUNT_RANGES[unit]
        amount = (
            stored.amount
            if low <= stored.amount <= high
            else DEFAULT_EXTERNAL_REMINDER_AMOUNT
        )
        return ExternalReminderSettings(
            enabled=stored.enabled,
            amount=amount,
            unit=unit,
            default_directory=stored.default_directory,
            started_at=stored.started_at,
            last_export_at=stored.last_export_at,
            snoozed_until=stored.snoozed_until,
        )

    @staticmethod
    def _external_directory_available(directory: str | None) -> bool:
        if directory is None:
            return True
        candidate = Path(directory).expanduser()
        if not candidate.is_absolute():
            return False
        try:
            return candidate.is_dir()
        except OSError:
            return False

    @staticmethod
    def _normalize_external_directory(directory: str | None) -> str | None:
        if directory is None:
            return None
        cleaned = directory.strip()
        if not cleaned:
            return None
        candidate = Path(cleaned).expanduser()
        if not candidate.is_absolute():
            raise InvalidBackupRequest(
                "choose an absolute external backup folder"
            )
        if candidate.exists() and not candidate.is_dir():
            raise InvalidBackupRequest(
                "the external backup location is not a folder"
            )
        return str(candidate.resolve())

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
            service.disk_usage(backup_dir=directory, entries=entries),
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
        dated: bool = False,
    ) -> BackupEntry:
        """Write a portable copy without touching reminder state.

        Profile deletion uses this path, so an archive created while removing
        a profile must not count as the user's external backup.
        """
        return self.require_backup_service().export(
            destination,
            overwrite=overwrite,
            dated=dated,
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
