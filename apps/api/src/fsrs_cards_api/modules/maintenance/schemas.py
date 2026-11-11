"""Request/response schemas for library maintenance."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from fsrs_cards_api.modules.maintenance.settings import (
    MAX_AUTO_INTERVAL_MINUTES,
    MAX_DAILY_COUNT,
    MAX_MONTHLY_COUNT,
    MAX_RECENT_COUNT,
    MAX_WEEKLY_COUNT,
    MIN_AUTO_INTERVAL_MINUTES,
    MIN_RECENT_COUNT,
)

BackupReason = Literal["auto", "daily", "pre-migration", "manual", "pre-restore"]
MediaFormat = Literal["none", "legacy", "current"]
ReminderUnit = Literal["days", "weeks", "months"]


class CreateBackupSchema(BaseModel):
    reason: Literal["manual", "pre-restore"] = "manual"


class BackupOut(BaseModel):
    name: str
    path: str
    reason: BackupReason
    created_at: datetime
    size_bytes: int = Field(ge=0)
    schema_version: int | None
    media_size_bytes: int | None = Field(default=None, ge=0)
    media_format: MediaFormat = "none"
    media_blob_count: int | None = Field(default=None, ge=0)
    media_blob_bytes: int | None = Field(default=None, ge=0)
    tiers: list[str] = []


class BackupSettingsOut(BaseModel):
    directory: str | None
    auto_interval_minutes: int
    recent_count: int
    daily_count: int
    weekly_count: int
    monthly_count: int
    directory_available: bool = True


class UpdateBackupSettingsSchema(BaseModel):
    # Required, and explicitly null for the library-adjacent default, so an
    # omitted field cannot silently reset a chosen folder.
    directory: str | None
    auto_interval_minutes: int = Field(
        ge=MIN_AUTO_INTERVAL_MINUTES,
        le=MAX_AUTO_INTERVAL_MINUTES,
    )
    recent_count: int = Field(ge=MIN_RECENT_COUNT, le=MAX_RECENT_COUNT)
    daily_count: int = Field(ge=0, le=MAX_DAILY_COUNT)
    weekly_count: int = Field(ge=0, le=MAX_WEEKLY_COUNT)
    monthly_count: int = Field(ge=0, le=MAX_MONTHLY_COUNT)


class BackupSettingsUpdateOut(BackupSettingsOut):
    backup_dir: str
    pruned_count: int = Field(ge=0)


class ExternalReminderSettingsOut(BaseModel):
    enabled: bool
    amount: int
    unit: ReminderUnit
    default_directory: str | None
    default_directory_available: bool


class ExternalReminderStatusOut(BaseModel):
    started_at: datetime
    last_external_export_at: datetime | None
    snoozed_until: datetime | None
    next_due_at: datetime
    is_due: bool
    snooze_days: int = Field(ge=1, le=30)


class ExternalReminderOut(BaseModel):
    supported: bool
    settings: ExternalReminderSettingsOut | None = None
    status: ExternalReminderStatusOut | None = None


class UpdateExternalReminderSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    amount: int | None = None
    unit: ReminderUnit | None = None
    default_directory: str | None = None


class BackupListOut(BaseModel):
    supported: bool
    library_path: str | None
    backup_dir: str | None
    settings: BackupSettingsOut | None = None
    disk_usage_bytes: int = Field(default=0, ge=0)
    backups: list[BackupOut]


class ExportBackupSchema(BaseModel):
    destination: str = Field(min_length=1)
    overwrite: bool = False
    mode: Literal["exact", "dated"] = "exact"


class BackupExportOut(BaseModel):
    name: str
    path: str
    size_bytes: int = Field(ge=0)
    schema_version: int | None
    media_size_bytes: int | None = Field(default=None, ge=0)
    media_format: MediaFormat = "none"
    media_blob_count: int | None = Field(default=None, ge=0)
    media_blob_bytes: int | None = Field(default=None, ge=0)


class ValidateBackupSchema(BaseModel):
    path: str = Field(min_length=1)


class BackupValidationOut(BaseModel):
    path: str
    valid: bool
    error: str | None = None
    schema_version: int | None
    size_bytes: int | None = Field(default=None, ge=0)
    media_size_bytes: int | None = Field(default=None, ge=0)
    is_folder: bool = False
    library_id: str | None = None
    media_format: MediaFormat = "none"
    media_blob_count: int | None = Field(default=None, ge=0)
    media_blob_bytes: int | None = Field(default=None, ge=0)
