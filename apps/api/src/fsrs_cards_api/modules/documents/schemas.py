"""API schemas for standalone documents."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from .models import (
    BODY_MAX_LENGTH,
    CONTEXT_MAX_LENGTH,
    MAX_TAGS,
    SOURCE_MAX_LENGTH,
    SUMMARY_MAX_LENGTH,
    TITLE_MAX_LENGTH,
)


class DocumentCreateSchema(BaseModel):
    title: str = Field(default="", max_length=TITLE_MAX_LENGTH)
    body: str = Field(default="", max_length=BODY_MAX_LENGTH)
    context: str = Field(default="", max_length=CONTEXT_MAX_LENGTH)
    summary: str = Field(default="", max_length=SUMMARY_MAX_LENGTH)
    source: str = Field(default="", max_length=SOURCE_MAX_LENGTH)
    tags: list[str] = Field(default_factory=list, max_length=MAX_TAGS)


class DocumentUpdateSchema(BaseModel):
    title: str | None = Field(default=None, max_length=TITLE_MAX_LENGTH)
    body: str | None = Field(default=None, max_length=BODY_MAX_LENGTH)
    context: str | None = Field(default=None, max_length=CONTEXT_MAX_LENGTH)
    summary: str | None = Field(default=None, max_length=SUMMARY_MAX_LENGTH)
    source: str | None = Field(default=None, max_length=SOURCE_MAX_LENGTH)
    tags: list[str] | None = Field(default=None, max_length=MAX_TAGS)


class DocumentSummaryOut(BaseModel):
    document_id: UUID
    title: str
    context: str
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class DocumentOut(BaseModel):
    document_id: UUID
    title: str
    body: str
    context: str
    summary: str
    source: str
    tags: list[str]
    created_at: datetime
    updated_at: datetime
