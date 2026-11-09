"""Request/response schemas for library maintenance."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

BackupReason = Literal["daily", "pre-migration", "manual", "pre-restore"]


class CreateBackupSchema(BaseModel):
    reason: Literal["manual", "pre-restore"] = "manual"


class BackupOut(BaseModel):
    name: str
    reason: BackupReason
    created_at: datetime
    size_bytes: int = Field(ge=0)
    schema_version: int | None
    media_size_bytes: int | None = Field(default=None, ge=0)


class BackupListOut(BaseModel):
    supported: bool
    library_path: str | None
    backup_dir: str | None
    backups: list[BackupOut]
