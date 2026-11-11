"""Request/response schemas for local desktop profiles."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, Field


class ProfileStatusOut(BaseModel):
    user_id: UUID
    display_name: str
    locked: bool
    has_password: bool
    password_min_length: int


class UnlockProfileSchema(BaseModel):
    password: str = Field(min_length=1, max_length=1024)


class SetProfilePasswordSchema(BaseModel):
    current_password: str | None = Field(default=None, max_length=1024)
    # The service validates the local minimum so the error code is
    # ``weak_password`` rather than a generic request-validation envelope.
    new_password: str = Field(min_length=1, max_length=1024)


class RemoveProfilePasswordSchema(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)


class RenameProfileSchema(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    current_password: str | None = Field(default=None, max_length=1024)


class PrepareProfileDeleteSchema(BaseModel):
    password: str | None = Field(default=None, max_length=1024)


class ProfileDeletePrepareOut(BaseModel):
    token: str
    backup_path: str
    expires_at_unix: int
