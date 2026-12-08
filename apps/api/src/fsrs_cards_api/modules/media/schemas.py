"""Media API schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

MediaMimeType = Literal[
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/svg+xml",
    "video/mp4",
    "audio/mpeg",
    "audio/wav",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/flac",
]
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


class MediaOut(BaseModel):
    media_id: UUID
    original_name: str
    description: str | None
    mime_type: MediaMimeType
    kind: MediaKind
    byte_size: int
    width: int | None
    height: int | None
    duration_ms: int | None
    tags: list[str]
    created_at: datetime
    deleted_at: datetime | None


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


class MediaTagCountOut(BaseModel):
    tag: str
    count: int


class MediaListOut(BaseModel):
    items: list[MediaListItemOut]
    total: int
    offset: int
    limit: int
    total_bytes: int
    unused_count: int
    kind_counts: MediaKindCountsOut
    tag_counts: list[MediaTagCountOut]
    recycled_count: int


class MediaBulkDeleteSchema(BaseModel):
    media_ids: list[UUID] = Field(min_length=1, max_length=500)


class MediaDeleteUnusedSchema(BaseModel):
    kind: MediaKindFilter = "all"
    q: str = Field(default="", max_length=200)
    tags: list[str] = Field(default_factory=list, max_length=32)


class MediaBulkDeleteOut(BaseModel):
    deleted: list[UUID]
    in_use: list[UUID]
    missing: list[UUID]


class MediaUpdateSchema(BaseModel):
    original_name: str | None = Field(default=None, max_length=255)
    tags: list[str] | None = Field(default=None, max_length=32)
    description: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _require_a_field(self) -> Self:
        supplied = self.model_fields_set
        if not supplied:
            raise ValueError(
                "At least one of original_name, tags or description is required."
            )
        if "original_name" in supplied and self.original_name is None:
            raise ValueError("original_name cannot be null.")
        if "tags" in supplied and self.tags is None:
            raise ValueError("tags cannot be null; use [] to clear them.")
        return self


class MediaBulkTagsSchema(BaseModel):
    media_ids: list[UUID] = Field(min_length=1, max_length=500)
    add: list[str] = Field(default_factory=list, max_length=32)
    remove: list[str] = Field(default_factory=list, max_length=32)

    @model_validator(mode="after")
    def _require_a_change(self) -> Self:
        if not any(tag.strip() for tag in self.add) and not any(
            tag.strip() for tag in self.remove
        ):
            raise ValueError("At least one tag to add or remove is required.")
        return self


class MediaBulkTagsOut(BaseModel):
    updated: list[UUID]
    missing: list[UUID]


class MediaRestoreOut(BaseModel):
    restored: list[UUID]
    missing: list[UUID]


class MediaPurgeOut(BaseModel):
    purged: list[UUID]
    in_use: list[UUID]
    missing: list[UUID]


class MediaEmptyRecycleOut(BaseModel):
    purged: list[UUID]
    in_use: list[UUID]


class MediaTagSuggestionOut(BaseModel):
    tag: str
    score: float
    support: int
    tier: Literal["named", "curated", "cooccurrence", "semantic"]
    reason: Literal[
        "alt",
        "link",
        "title",
        "note_tag",
        "nearby",
        "cooccurrence",
        "similar_notes",
    ]


class MediaTagSuggestionsOut(BaseModel):
    items: list[MediaTagSuggestionOut]
    mode: Literal["lexical", "hybrid"]
    indexed: int
    total: int
    coverage: float


class MediaTagRenameSchema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_tag: str = Field(alias="from", max_length=64)
    to_tag: str = Field(alias="to", max_length=64)


class MediaTagDeleteSchema(BaseModel):
    tag: str = Field(max_length=64)


class MediaTagRenameOut(BaseModel):
    affected: int


class MediaTagDeleteOut(BaseModel):
    affected: int
