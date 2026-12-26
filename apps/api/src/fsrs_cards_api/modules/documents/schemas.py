"""API schemas for standalone documents and their folders."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from .models import (
    BODY_MAX_LENGTH,
    COMMENTS_MAX_LENGTH,
    CONTEXT_MAX_LENGTH,
    FOLDER_NAME_MAX_LENGTH,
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
    comments: str = Field(default="", max_length=COMMENTS_MAX_LENGTH)
    source: str = Field(default="", max_length=SOURCE_MAX_LENGTH)
    tags: list[str] = Field(default_factory=list, max_length=MAX_TAGS)
    folder_id: UUID | None = None


class DocumentUpdateSchema(BaseModel):
    title: str | None = Field(default=None, max_length=TITLE_MAX_LENGTH)
    body: str | None = Field(default=None, max_length=BODY_MAX_LENGTH)
    context: str | None = Field(default=None, max_length=CONTEXT_MAX_LENGTH)
    summary: str | None = Field(default=None, max_length=SUMMARY_MAX_LENGTH)
    comments: str | None = Field(default=None, max_length=COMMENTS_MAX_LENGTH)
    source: str | None = Field(default=None, max_length=SOURCE_MAX_LENGTH)
    tags: list[str] | None = Field(default=None, max_length=MAX_TAGS)
    folder_id: UUID | None = None


class DocumentSummaryOut(BaseModel):
    document_id: UUID
    title: str
    context: str
    folder_id: UUID | None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class DocumentOut(BaseModel):
    document_id: UUID
    title: str
    body: str
    context: str
    summary: str
    comments: str
    source: str
    folder_id: UUID | None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


class DocumentFolderCreateSchema(BaseModel):
    name: str = Field(default="", max_length=FOLDER_NAME_MAX_LENGTH)
    parent_id: UUID | None = None


class DocumentFolderUpdateSchema(BaseModel):
    name: str | None = Field(default=None, max_length=FOLDER_NAME_MAX_LENGTH)
    parent_id: UUID | None = None
    position: int | None = Field(default=None, ge=0)


class DocumentFolderOut(BaseModel):
    folder_id: UUID
    parent_id: UUID | None
    name: str
    position: int
    created_at: datetime
    updated_at: datetime
