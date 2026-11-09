"""HTTP API for local library backups."""

from __future__ import annotations

from typing import cast

from fastapi import APIRouter, status

from fsrs_cards_api.infrastructure.backup.service import BackupEntry, BackupService
from fsrs_cards_api.modules.maintenance.schemas import (
    BackupListOut,
    BackupOut,
    BackupReason,
    CreateBackupSchema,
)
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep
from fsrs_cards_api.shared.errors import ApiError

router = APIRouter(prefix="/v1/maintenance", tags=["maintenance"])

_UNSUPPORTED_MESSAGE = (
    "Backups are only available for desktop SQLite libraries. "
    "Hosted PostgreSQL deployments should use pg_dump/pg_restore."
)


def _entry_out(entry: BackupEntry) -> BackupOut:
    return BackupOut(
        name=entry.name,
        reason=cast(BackupReason, entry.reason),
        created_at=entry.created_at,
        size_bytes=entry.size_bytes,
        schema_version=entry.schema_version,
        media_size_bytes=entry.media_size_bytes,
    )


@router.get("/backups", response_model=BackupListOut)
def list_backups(context: ContextDep, _user: LocalUserDep) -> BackupListOut:
    service = context.backup_service
    if service is None:
        return BackupListOut(
            supported=False,
            library_path=context.library_file,
            backup_dir=None,
            backups=[],
        )
    return BackupListOut(
        supported=True,
        library_path=str(service.library_path),
        backup_dir=str(service.backup_dir),
        backups=[_entry_out(entry) for entry in service.list_backups()],
    )


@router.post(
    "/backups",
    response_model=BackupOut,
    status_code=status.HTTP_201_CREATED,
)
def create_backup(
    payload: CreateBackupSchema,
    context: ContextDep,
    _user: LocalUserDep,
) -> BackupOut:
    service: BackupService | None = context.backup_service
    if service is None:
        raise ApiError(409, "backup_unsupported", _UNSUPPORTED_MESSAGE)
    return _entry_out(service.create(payload.reason))
