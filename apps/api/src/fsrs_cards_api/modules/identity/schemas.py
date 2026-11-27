"""Pydantic schemas for the identity API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class RegisterSchema(BaseModel):
    email: EmailStr = Field(max_length=320)
    password: str = Field(min_length=1, max_length=1024)
    display_name: str | None = Field(default=None, min_length=1, max_length=200)


class LoginSchema(BaseModel):
    email: EmailStr = Field(max_length=320)
    password: str = Field(min_length=1, max_length=1024)


class UserOut(BaseModel):
    user_id: UUID
    display_name: str
    email: str | None
    is_local: bool


class AuthTokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"]
    expires_at: datetime
    user: UserOut


class AuthConfigOut(BaseModel):
    auth_mode: Literal["local", "bearer"]
    login_enabled: bool
    registration_enabled: bool
    password_min_length: int


class StorageKeyOut(BaseModel):
    key: str
    version: int
