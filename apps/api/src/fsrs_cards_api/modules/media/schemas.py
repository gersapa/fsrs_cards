"""Media API schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

MediaMimeType = Literal["image/png", "image/jpeg", "image/webp"]


class MediaOut(BaseModel):
    media_id: UUID
    original_name: str
    mime_type: MediaMimeType
    byte_size: int
    width: int
    height: int
    created_at: datetime


class MediaListItemOut(MediaOut):
    usage_count: int


class MediaListOut(BaseModel):
    items: list[MediaListItemOut]
    total_bytes: int
