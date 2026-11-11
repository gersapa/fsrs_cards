"""Persistence for per-profile backup preferences."""

from __future__ import annotations

from datetime import datetime

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.maintenance.settings import BackupSettings

from .models import backup_settings


class SqlBackupSettingsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_for_user(self, user_id: UserId) -> BackupSettings | None:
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
        return BackupSettings(
            directory=row["directory"],
            auto_interval_minutes=int(row["auto_interval_minutes"]),
            recent_count=int(row["recent_count"]),
            daily_count=int(row["daily_count"]),
            weekly_count=int(row["weekly_count"]),
            monthly_count=int(row["monthly_count"]),
        )

    def upsert_for_user(
        self,
        user_id: UserId,
        settings: BackupSettings,
        *,
        updated_at: datetime,
    ) -> None:
        values = {
            "directory": settings.directory,
            "auto_interval_minutes": settings.auto_interval_minutes,
            "recent_count": settings.recent_count,
            "daily_count": settings.daily_count,
            "weekly_count": settings.weekly_count,
            "monthly_count": settings.monthly_count,
            "updated_at": updated_at,
        }
        existing = self._session.execute(
            select(backup_settings.c.user_id).where(
                backup_settings.c.user_id == user_id
            )
        ).first()
        if existing is None:
            try:
                with self._session.begin_nested():
                    self._session.execute(
                        insert(backup_settings).values(
                            user_id=user_id, **values
                        )
                    )
            except IntegrityError:
                self._session.execute(
                    update(backup_settings)
                    .where(backup_settings.c.user_id == user_id)
                    .values(**values)
                )
        else:
            self._session.execute(
                update(backup_settings)
                .where(backup_settings.c.user_id == user_id)
                .values(**values)
            )
