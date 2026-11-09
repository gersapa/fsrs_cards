"""Image media domain models."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from fsrs_core.kernel.ids import UserId


@dataclass(frozen=True, slots=True)
class MediaMetadata:
    media_id: UUID
    user_id: UserId
    sha256: str
    mime_type: str
    original_name: str
    byte_size: int
    width: int
    height: int
    created_at: datetime


@dataclass(frozen=True, slots=True)
class MediaFile(MediaMetadata):
    content: bytes


@dataclass(frozen=True, slots=True)
class MediaListItem(MediaMetadata):
    usage_count: int


@dataclass(frozen=True, slots=True)
class MediaListResult:
    items: tuple[MediaListItem, ...]
    total_bytes: int
