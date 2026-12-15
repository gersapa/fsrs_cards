"""Pure filtering, sorting, and paging for the Media Library."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from .models import (
    MediaKindCounts,
    MediaKindFilter,
    MediaListItem,
    MediaListResult,
    MediaMetadata,
    MediaSort,
    MediaTagCount,
    MediaUsageFilter,
    SortDirection,
)

_KIND_RANK = {"image": 0, "audio": 1, "video": 2, "other": 3}


@dataclass(frozen=True, slots=True)
class MediaQuery:
    kind: MediaKindFilter = "all"
    usage: MediaUsageFilter = "all"
    q: str = ""
    tags: tuple[str, ...] = ()
    deleted: bool = False
    sort: MediaSort = "created"
    direction: SortDirection = "desc"
    limit: int = 50
    offset: int = 0


def _item(
    row: MediaMetadata,
    counts: Mapping[UUID, int],
    tags: Mapping[UUID, tuple[str, ...]] | None = None,
) -> MediaListItem:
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
        duration_ms=row.duration_ms,
        created_at=row.created_at,
        deleted_at=row.deleted_at,
        usage_count=counts.get(row.media_id, 0),
        tags=(tags or {}).get(row.media_id, ()),
    )


def _matches_kind(item: MediaListItem, kind: MediaKindFilter) -> bool:
    return kind == "all" or item.kind == kind


def _matches_usage(item: MediaListItem, usage: MediaUsageFilter) -> bool:
    if usage == "used":
        return item.usage_count > 0
    if usage == "unused":
        return item.usage_count == 0
    return True


def _matches_query(item: MediaListItem, q: str) -> bool:
    needle = q.strip().casefold()
    if not needle:
        return True
    if needle in item.original_name.casefold():
        return True
    if needle in str(item.media_id).casefold():
        return True
    return any(needle in tag for tag in item.tags)


def _matches_tags(item: MediaListItem, tags: Sequence[str]) -> bool:
    return all(tag in item.tags for tag in tags)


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
    if sort == "deleted":
        return item.deleted_at or datetime.min.replace(tzinfo=UTC)
    return (item.width or 0) * (item.height or 0)


def _sort(items: list[MediaListItem], sort: MediaSort, direction: SortDirection) -> None:
    # Stable two-pass sort: the tie-break stays ascending while only the primary
    # key follows the requested direction.
    items.sort(key=lambda item: (item.original_name.casefold(), str(item.media_id)))
    items.sort(key=lambda item: _primary(item, sort), reverse=direction == "desc")


def select_media_page(
    rows: Sequence[MediaMetadata],
    counts: Mapping[UUID, int],
    query: MediaQuery,
    tags: Mapping[UUID, tuple[str, ...]] | None = None,
    *,
    recycled_count: int = 0,
) -> MediaListResult:
    items = [_item(row, counts, tags) for row in rows]
    q = query.q.strip()
    selected_tags = query.tags

    matching = [
        item
        for item in items
        if _matches_kind(item, query.kind)
        and _matches_usage(item, query.usage)
        and _matches_query(item, q)
        and _matches_tags(item, selected_tags)
    ]
    _sort(matching, query.sort, query.direction)

    limit = max(1, min(200, query.limit))
    offset = max(0, query.offset)
    page = tuple(matching[offset : offset + limit])

    counts_scope = [
        item
        for item in items
        if _matches_usage(item, query.usage)
        and _matches_query(item, q)
        and _matches_tags(item, selected_tags)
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
        and _matches_query(item, q)
        and _matches_tags(item, selected_tags)
        and item.usage_count == 0
    )
    tag_counter: Counter[str] = Counter()
    for item in items:
        if (
            _matches_kind(item, query.kind)
            and _matches_usage(item, query.usage)
            and _matches_query(item, q)
        ):
            tag_counter.update(item.tags)

    return MediaListResult(
        items=page,
        total=len(matching),
        offset=offset,
        limit=limit,
        total_bytes=sum(item.byte_size for item in matching),
        unused_count=unused_count,
        kind_counts=kind_counts,
        tag_counts=tuple(
            MediaTagCount(tag=tag, count=count)
            for tag, count in sorted(tag_counter.items())
        ),
        recycled_count=recycled_count,
    )


def matching_media(
    rows: Sequence[MediaMetadata],
    counts: Mapping[UUID, int],
    *,
    kind: MediaKindFilter = "all",
    q: str = "",
    tags: Sequence[str] = (),
    tag_map: Mapping[UUID, tuple[str, ...]] | None = None,
) -> list[MediaListItem]:
    """Rows matching a kind/name/tag scope, ignoring usage and paging."""
    needle = q.strip()
    return [
        item
        for item in (_item(row, counts, tag_map) for row in rows)
        if _matches_kind(item, kind)
        and _matches_query(item, needle)
        and _matches_tags(item, tags)
    ]
