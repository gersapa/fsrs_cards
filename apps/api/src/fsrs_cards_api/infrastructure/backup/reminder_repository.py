"""Persistence for the external backup reminder.

Reminder state lives beside the regular backup preferences but is written only
through this repository, so a full backup-settings save can never clear an
export timestamp or a snooze.
"""

from __future__ import annotations

from datetime import datetime

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.maintenance.settings import (
    ExternalReminderSettings,
)

from .models import backup_settings


class SqlExternalBackupReminderRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_for_user(self, user_id: UserId) -> ExternalReminderSettings | None:
        row = (
            self._session.execute(
                select(backup_settings).where(
                    backup_settings.c.user_id == user_id
                )
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        return ExternalReminderSettings(
            enabled=bool(row["external_reminder_enabled"]),
            amount=int(row["external_reminder_amount"]),
            unit=str(row["external_reminder_unit"]),
            default_directory=row["external_default_directory"],
            started_at=row["external_reminder_started_at"],
            last_export_at=row["external_last_export_at"],
            snoozed_until=row["external_snoozed_until"],
        )

    def ensure_for_user(
        self,
        user_id: UserId,
        now: datetime,
    ) -> ExternalReminderSettings:
        existing = self.get_for_user(user_id)
        if existing is not None:
            if existing.started_at is None:
                self._session.execute(
                    update(backup_settings)
                    .where(backup_settings.c.user_id == user_id)
                    .values(
                        external_reminder_started_at=now,
                        updated_at=now,
                    )
                )
                return ExternalReminderSettings(
                    enabled=existing.enabled,
                    amount=existing.amount,
                    unit=existing.unit,
                    default_directory=existing.default_directory,
                    started_at=now,
                    last_export_at=existing.last_export_at,
                    snoozed_until=existing.snoozed_until,
                )
            return existing
        try:
            with self._session.begin_nested():
                self._session.execute(
                    insert(backup_settings).values(
                        user_id=user_id,
                        external_reminder_started_at=now,
                        updated_at=now,
                    )
                )
        except IntegrityError:
            pass
        return (
            self.get_for_user(user_id)
            or ExternalReminderSettings(started_at=now)
        )

    def update_for_user(
        self,
        user_id: UserId,
        *,
        enabled: bool | None,
        amount: int | None,
        unit: str | None,
        default_directory: str | None,
        set_default_directory: bool,
        updated_at: datetime,
    ) -> None:
        self.ensure_for_user(user_id, updated_at)
        values: dict[str, object] = {"updated_at": updated_at}
        if enabled is not None:
            values["external_reminder_enabled"] = enabled
        if amount is not None:
            values["external_reminder_amount"] = amount
        if unit is not None:
            values["external_reminder_unit"] = unit
        if set_default_directory:
            values["external_default_directory"] = default_directory
        self._session.execute(
            update(backup_settings)
            .where(backup_settings.c.user_id == user_id)
            .values(**values)
        )

    def record_external_export(
        self,
        user_id: UserId,
        exported_at: datetime,
        now: datetime,
    ) -> None:
        self.ensure_for_user(user_id, now)
        self._session.execute(
            update(backup_settings)
            .where(backup_settings.c.user_id == user_id)
            .values(
                external_last_export_at=exported_at,
                external_snoozed_until=None,
                updated_at=now,
            )
        )

    def snooze_until(
        self,
        user_id: UserId,
        until: datetime,
        now: datetime,
    ) -> None:
        self.ensure_for_user(user_id, now)
        self._session.execute(
            update(backup_settings)
            .where(backup_settings.c.user_id == user_id)
            .values(
                external_snoozed_until=until,
                updated_at=now,
            )
        )

    def clear_snooze(self, user_id: UserId, now: datetime) -> None:
        self._session.execute(
            update(backup_settings)
            .where(backup_settings.c.user_id == user_id)
            .values(
                external_snoozed_until=None,
                updated_at=now,
            )
        )
