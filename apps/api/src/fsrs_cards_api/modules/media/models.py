"""Media domain models."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, cast
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import MediaUsageReference

MediaKind = Literal["image", "audio", "video", "other"]
MediaKindFilter = Literal["all", "image", "audio", "video"]
MediaUsageFilter = Literal["all", "used", "unused"]
MediaSort = Literal[
    "created",
    "deleted",
    "name",
    "kind",
    "size",
    "usage",
    "dimensions",
]
SortDirection = Literal["asc", "desc"]
MediaTagSuggestionMode = Literal["lexical", "hybrid"]
MediaTagSuggestionTier = Literal[
    "named",
    "curated",
    "cooccurrence",
    "semantic",
]
MediaTagSuggestionReason = Literal[
    "alt",
    "link",
    "title",
    "note_tag",
    "nearby",
    "cooccurrence",
    "similar_notes",
]


def media_kind(mime_type: str) -> MediaKind:
    prefix = mime_type.split("/", 1)[0].lower()
    if prefix in ("image", "audio", "video"):
        return cast(MediaKind, prefix)
    return "other"


@dataclass(frozen=True, slots=True)
class MediaMetadata:
    media_id: UUID
    user_id: UserId
    sha256: str
    mime_type: str
    original_name: str
    byte_size: int
    width: int | None
    height: int | None
    created_at: datetime
    duration_ms: int | None = field(default=None, kw_only=True)
    deleted_at: datetime | None = field(default=None, kw_only=True)
    description: str | None = field(default=None, kw_only=True)

    @property
    def kind(self) -> MediaKind:
        return media_kind(self.mime_type)


@dataclass(frozen=True, slots=True)
class MediaFile(MediaMetadata):
    content: bytes


@dataclass(frozen=True, slots=True)
class MediaListItem(MediaMetadata):
    usage_count: int
    tags: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class MediaKindCounts:
    all: int
    image: int
    audio: int
    video: int


@dataclass(frozen=True, slots=True)
class MediaTagCount:
    tag: str
    count: int


@dataclass(frozen=True, slots=True)
class MediaListResult:
    items: tuple[MediaListItem, ...]
    total: int
    offset: int
    limit: int
    total_bytes: int
    unused_count: int
    kind_counts: MediaKindCounts
    tag_counts: tuple[MediaTagCount, ...] = ()
    recycled_count: int = 0


@dataclass(frozen=True, slots=True)
class MediaDetail:
    item: MediaListItem
    used_by: tuple[MediaUsageReference, ...]
    used_by_truncated: bool


@dataclass(frozen=True, slots=True)
class MediaDeleteResult:
    deleted: tuple[UUID, ...]
    in_use: tuple[UUID, ...]
    missing: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class MediaTagBulkResult:
    updated: tuple[UUID, ...]
    missing: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class MediaRestoreResult:
    restored: tuple[UUID, ...]
    missing: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class MediaPurgeResult:
    purged: tuple[UUID, ...]
    in_use: tuple[UUID, ...]
    missing: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class MediaBlobRef:
    sha256: str
    storage_name: str | None


@dataclass(frozen=True, slots=True)
class MediaIngestItem:
    """One media asset supplied by a bulk import (container media entry)."""

    data: bytes
    original_name: str | None = None
    media_id: UUID | None = None
    description: str | None = None
    tags: tuple[str, ...] = ()
    created_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class MediaIngestResult:
    """Outcome of ingesting one unique SHA-256 in a bulk import."""

    media_id: UUID
    sha256: str
    created: bool
    restored: bool
    requested_media_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class MediaIndexRow:
    created_at: datetime
    original_name: str
    storage_name: str
    sha256: str
    byte_size: int
    width: int | None
    height: int | None
    media_id: UUID
    deleted_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class MediaTagSuggestion:
    tag: str
    score: float
    support: int
    tier: MediaTagSuggestionTier
    reason: MediaTagSuggestionReason


@dataclass(frozen=True, slots=True)
class MediaTagSuggestions:
    items: tuple[MediaTagSuggestion, ...]
    mode: MediaTagSuggestionMode
    indexed: int = 0
    total: int = 0
    coverage: float = 0.0


@dataclass(frozen=True, slots=True)
class SemanticMediaCandidate:
    media_id: UUID
    weight: float


@dataclass(frozen=True, slots=True)
class SemanticMediaResult:
    candidates: tuple[SemanticMediaCandidate, ...]
    indexed: int
    total: int
    coverage: float
