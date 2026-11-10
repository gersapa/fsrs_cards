"""Media API schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

MediaMimeType = Literal["image/png", "image/jpeg", "image/webp"]
MediaKind = Literal["image", "audio", "video", "other"]
MediaKindFilter = Literal["all", "image", "audio", "video"]
MediaUsageFilter = Literal["all", "used", "unused"]
MediaSort = Literal["created", "name", "kind", "size", "usage", "dimensions"]
SortDirection = Literal["asc", "desc"]


class MediaOut(BaseModel):
    media_id: UUID
    original_name: str
    mime_type: MediaMimeType
    kind: MediaKind
    byte_size: int
    width: int
    height: int
    created_at: datetime


class MediaListItemOut(MediaOut):
    usage_count: int


class MediaUsageNoteOut(BaseModel):
    note_id: UUID
    title: str
    deck_id: UUID
    deck_path: str
    updated_at: datetime


class MediaDetailOut(MediaListItemOut):
    used_by: list[MediaUsageNoteOut]
    used_by_truncated: bool


class MediaKindCountsOut(BaseModel):
    all: int
    image: int
    audio: int
    video: int


class MediaListOut(BaseModel):
    items: list[MediaListItemOut]
    total: int
    offset: int
    limit: int
    total_bytes: int
    unused_count: int
    kind_counts: MediaKindCountsOut


class MediaBulkDeleteSchema(BaseModel):
    media_ids: list[UUID] = Field(min_length=1, max_length=500)


class MediaDeleteUnusedSchema(BaseModel):
    kind: MediaKindFilter = "all"
    q: str = Field(default="", max_length=200)


class MediaBulkDeleteOut(BaseModel):
    deleted: list[UUID]
    in_use: list[UUID]
    missing: list[UUID]
