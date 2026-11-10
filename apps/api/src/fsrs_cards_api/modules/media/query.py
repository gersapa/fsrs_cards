"""Pure filtering, sorting, and paging for the Media Library."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from .models import (
    MediaKindCounts,
    MediaKindFilter,
    MediaListItem,
    MediaListResult,
    MediaMetadata,
    MediaSort,
    MediaUsageFilter,
    SortDirection,
)

_KIND_RANK = {"image": 0, "audio": 1, "video": 2, "other": 3}


@dataclass(frozen=True, slots=True)
class MediaQuery:
    kind: MediaKindFilter = "all"
    usage: MediaUsageFilter = "all"
    q: str = ""
    sort: MediaSort = "created"
    direction: SortDirection = "desc"
    limit: int = 50
    offset: int = 0


def _item(row: MediaMetadata, counts: Mapping[UUID, int]) -> MediaListItem:
    if isinstance(row, MediaListItem):
        return row
    return MediaListItem(
        media_id=row.media_id,
        user_id=row.user_id,
        sha256=row.sha256,
        mime_type=row.mime_type,
        original_name=row.original_name,
        byte_size=row.byte_size,
        width=row.width,
        height=row.height,
        created_at=row.created_at,
        usage_count=counts.get(row.media_id, 0),
    )


def _matches_kind(item: MediaListItem, kind: MediaKindFilter) -> bool:
    return kind == "all" or item.kind == kind


def _matches_usage(item: MediaListItem, usage: MediaUsageFilter) -> bool:
    if usage == "used":
        return item.usage_count > 0
    if usage == "unused":
        return item.usage_count == 0
    return True


def _matches_name(item: MediaListItem, q: str) -> bool:
    needle = q.strip().casefold()
    return not needle or needle in item.original_name.casefold()


def _primary(item: MediaListItem, sort: MediaSort) -> Any:
    if sort == "name":
        return item.original_name.casefold()
    if sort == "created":
        return item.created_at
    if sort == "size":
        return item.byte_size
    if sort == "usage":
        return item.usage_count
    if sort == "kind":
        return _KIND_RANK[item.kind]
    return item.width * item.height


def _sort(items: list[MediaListItem], sort: MediaSort, direction: SortDirection) -> None:
    # Stable two-pass sort: the tie-break stays ascending while only the primary
    # key follows the requested direction.
    items.sort(key=lambda item: (item.original_name.casefold(), str(item.media_id)))
    items.sort(key=lambda item: _primary(item, sort), reverse=direction == "desc")


def select_media_page(
    rows: Sequence[MediaMetadata],
    counts: Mapping[UUID, int],
    query: MediaQuery,
) -> MediaListResult:
    items = [_item(row, counts) for row in rows]
    q = query.q.strip()

    matching = [
        item
        for item in items
        if _matches_kind(item, query.kind)
        and _matches_usage(item, query.usage)
        and _matches_name(item, q)
    ]
    _sort(matching, query.sort, query.direction)

    limit = max(1, min(200, query.limit))
    offset = max(0, query.offset)
    page = tuple(matching[offset : offset + limit])

    counts_scope = [
        item
        for item in items
        if _matches_usage(item, query.usage) and _matches_name(item, q)
    ]
    kind_counts = MediaKindCounts(
        all=len(counts_scope),
        image=sum(1 for item in counts_scope if item.kind == "image"),
        audio=sum(1 for item in counts_scope if item.kind == "audio"),
        video=sum(1 for item in counts_scope if item.kind == "video"),
    )
    unused_count = sum(
        1
        for item in items
        if _matches_kind(item, query.kind)
        and _matches_name(item, q)
        and item.usage_count == 0
    )

    return MediaListResult(
        items=page,
        total=len(matching),
        offset=offset,
        limit=limit,
        total_bytes=sum(item.byte_size for item in matching),
        unused_count=unused_count,
        kind_counts=kind_counts,
    )


def matching_media(
    rows: Sequence[MediaMetadata],
    counts: Mapping[UUID, int],
    *,
    kind: MediaKindFilter = "all",
    q: str = "",
) -> list[MediaListItem]:
    """Rows matching a kind/name scope, ignoring usage and paging."""
    needle = q.strip()
    return [
        item
        for item in (_item(row, counts) for row in rows)
        if _matches_kind(item, kind) and _matches_name(item, needle)
    ]
