"""API schemas for standalone documents."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from .models import BODY_MAX_LENGTH, TITLE_MAX_LENGTH


class DocumentCreateSchema(BaseModel):
    title: str = Field(default="", max_length=TITLE_MAX_LENGTH)
    body: str = Field(default="", max_length=BODY_MAX_LENGTH)


class DocumentUpdateSchema(BaseModel):
    title: str | None = Field(default=None, max_length=TITLE_MAX_LENGTH)
    body: str | None = Field(default=None, max_length=BODY_MAX_LENGTH)


class DocumentSummaryOut(BaseModel):
    document_id: UUID
    title: str
    created_at: datetime
    updated_at: datetime


class DocumentOut(BaseModel):
    document_id: UUID
    title: str
    body: str
    created_at: datetime
    updated_at: datetime
