"""HTTP API for local library backups."""

from __future__ import annotations

from dataclasses import replace
from typing import cast

from fastapi import APIRouter, status

from fsrs_cards_api.infrastructure.backup.service import BackupEntry
from fsrs_cards_api.modules.maintenance.errors import InvalidBackupRequest
from fsrs_cards_api.modules.maintenance.schemas import (
    BackupExportOut,
    BackupListOut,
    BackupOut,
    BackupReason,
    BackupSettingsOut,
    BackupSettingsUpdateOut,
    BackupValidationOut,
    CreateBackupSchema,
    ExportBackupSchema,
    ExternalReminderOut,
    ExternalReminderSettingsOut,
    ExternalReminderStatusOut,
    MediaFormat,
    ReminderUnit,
    UpdateBackupSettingsSchema,
    UpdateExternalReminderSchema,
    ValidateBackupSchema,
)
from fsrs_cards_api.modules.maintenance.service import (
    ExternalReminderSnapshot,
    MaintenanceService,
)
from fsrs_cards_api.modules.maintenance.settings import BackupSettings
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep
from fsrs_cards_api.shared.errors import ApiError

router = APIRouter(prefix="/v1/maintenance", tags=["maintenance"])

_UNSUPPORTED_MESSAGE = (
    "Backups are only available for desktop SQLite libraries. "
    "Hosted PostgreSQL deployments should use pg_dump/pg_restore."
)


def _service(context: ContextDep) -> MaintenanceService:
    service = context.maintenance_service
    if not service.supported:
        raise ApiError(409, "backup_unsupported", _UNSUPPORTED_MESSAGE)
    return service


def _entry_out(entry: BackupEntry) -> BackupOut:
    return BackupOut(
        name=entry.name,
        path=str(entry.path),
        reason=cast(BackupReason, entry.reason),
        created_at=entry.created_at,
        size_bytes=entry.size_bytes,
        schema_version=entry.schema_version,
        media_size_bytes=entry.media_size_bytes,
        media_format=cast(MediaFormat, entry.media_format),
        media_blob_count=entry.media_blob_count,
        media_blob_bytes=entry.media_blob_bytes,
        tiers=list(entry.tiers),
    )


def _settings_out(
    service: MaintenanceService,
    settings: BackupSettings,
) -> BackupSettingsOut:
    return BackupSettingsOut(
        directory=settings.directory,
        auto_interval_minutes=settings.auto_interval_minutes,
        recent_count=settings.recent_count,
        daily_count=settings.daily_count,
        weekly_count=settings.weekly_count,
        monthly_count=settings.monthly_count,
        directory_available=service.directory_available(settings),
    )


def _reminder_out(
    snapshot: ExternalReminderSnapshot,
) -> ExternalReminderOut:
    settings = snapshot.settings
    state = snapshot.state
    return ExternalReminderOut(
        supported=True,
        settings=ExternalReminderSettingsOut(
            enabled=settings.enabled,
            amount=settings.amount,
            unit=cast(ReminderUnit, settings.unit),
            default_directory=settings.default_directory,
            default_directory_available=snapshot.default_directory_available,
        ),
        status=ExternalReminderStatusOut(
            started_at=state.started_at,
            last_external_export_at=state.last_export_at,
            snoozed_until=state.snoozed_until,
            next_due_at=state.next_due_at,
            is_due=state.is_due,
            snooze_days=state.snooze_days,
        ),
    )


@router.get("/backups", response_model=BackupListOut)
def list_backups(context: ContextDep, user: LocalUserDep) -> BackupListOut:
    service = context.maintenance_service
    if not service.supported:
        return BackupListOut(
            supported=False,
            library_path=context.library_file,
            backup_dir=None,
            settings=None,
            backups=[],
        )
    entries, directory, settings, disk_usage, tiers = service.list_backups(user)
    return BackupListOut(
        supported=True,
        library_path=str(service.require_backup_service().library_path),
        backup_dir=str(directory),
        settings=_settings_out(service, settings),
        disk_usage_bytes=disk_usage,
        backups=[
            _entry_out(replace(entry, tiers=tiers.get(entry.name, ())))
            for entry in entries
        ],
    )


@router.post(
    "/backups",
    response_model=BackupOut,
    status_code=status.HTTP_201_CREATED,
)
def create_backup(
    payload: CreateBackupSchema,
    context: ContextDep,
    user: LocalUserDep,
) -> BackupOut:
    service = _service(context)
    return _entry_out(service.create(user, payload.reason))


@router.get("/backups/settings", response_model=BackupSettingsOut)
def get_backup_settings(
    context: ContextDep,
    user: LocalUserDep,
) -> BackupSettingsOut:
    service = _service(context)
    settings = service.settings_for(user)
    return _settings_out(service, settings)


@router.put("/backups/settings", response_model=BackupSettingsUpdateOut)
def update_backup_settings(
    payload: UpdateBackupSettingsSchema,
    context: ContextDep,
    user: LocalUserDep,
) -> BackupSettingsUpdateOut:
    service = _service(context)
    settings, pruned = service.update_settings(
        user,
        directory=payload.directory,
        auto_interval_minutes=payload.auto_interval_minutes,
        recent_count=payload.recent_count,
        daily_count=payload.daily_count,
        weekly_count=payload.weekly_count,
        monthly_count=payload.monthly_count,
    )
    return BackupSettingsUpdateOut(
        directory=settings.directory,
        auto_interval_minutes=settings.auto_interval_minutes,
        recent_count=settings.recent_count,
        daily_count=settings.daily_count,
        weekly_count=settings.weekly_count,
        monthly_count=settings.monthly_count,
        directory_available=service.directory_available(settings),
        backup_dir=str(service.effective_directory(settings)),
        pruned_count=pruned,
    )


@router.get("/backups/reminder", response_model=ExternalReminderOut)
def get_external_reminder(
    context: ContextDep,
    user: LocalUserDep,
) -> ExternalReminderOut:
    service = context.maintenance_service
    if not service.supported:
        return ExternalReminderOut(supported=False)
    return _reminder_out(service.reminder_state_for(user))


@router.patch("/backups/reminder", response_model=ExternalReminderOut)
def update_external_reminder(
    payload: UpdateExternalReminderSchema,
    context: ContextDep,
    user: LocalUserDep,
) -> ExternalReminderOut:
    service = _service(context)
    if not payload.model_dump(exclude_unset=True):
        raise InvalidBackupRequest("provide at least one reminder setting")
    return _reminder_out(
        service.update_reminder(
            user,
            enabled=payload.enabled,
            amount=payload.amount,
            unit=payload.unit,
            default_directory=payload.default_directory,
            set_default_directory=(
                "default_directory" in payload.model_fields_set
            ),
        )
    )


@router.post("/backups/reminder/snooze", response_model=ExternalReminderOut)
def snooze_external_reminder(
    context: ContextDep,
    user: LocalUserDep,
) -> ExternalReminderOut:
    service = _service(context)
    return _reminder_out(service.snooze_reminder(user))


@router.post(
    "/backups/export",
    response_model=BackupExportOut,
    status_code=status.HTTP_201_CREATED,
)
def export_backup(
    payload: ExportBackupSchema,
    context: ContextDep,
    user: LocalUserDep,
) -> BackupExportOut:
    entry = _service(context).export_for_user(
        user,
        payload.destination,
        overwrite=payload.overwrite,
        dated=payload.mode == "dated",
    )
    return BackupExportOut(
        name=entry.name,
        path=str(entry.path),
        size_bytes=entry.size_bytes,
        schema_version=entry.schema_version,
        media_size_bytes=entry.media_size_bytes,
        media_format=cast(MediaFormat, entry.media_format),
        media_blob_count=entry.media_blob_count,
        media_blob_bytes=entry.media_blob_bytes,
    )


@router.post("/backups/validate", response_model=BackupValidationOut)
def validate_backup(
    payload: ValidateBackupSchema,
    context: ContextDep,
    _user: LocalUserDep,
) -> BackupValidationOut:
    inspection = _service(context).inspect(payload.path)
    return BackupValidationOut(
        path=str(inspection.path),
        valid=inspection.valid,
        error=inspection.error,
        schema_version=inspection.schema_version,
        size_bytes=inspection.size_bytes,
        media_size_bytes=inspection.media_size_bytes,
        is_folder=inspection.is_folder,
        library_id=inspection.library_id,
        media_format=cast(MediaFormat, inspection.media_format),
        media_blob_count=inspection.media_blob_count,
        media_blob_bytes=inspection.media_blob_bytes,
    )
