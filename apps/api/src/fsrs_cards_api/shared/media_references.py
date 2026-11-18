"""The `media:<uuid>` reference grammar shared by content and media."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

MEDIA_REF_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])media:"
    r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
    re.IGNORECASE,
)

MentionKind = Literal["alt", "link", "nearby"]


def media_ids_in_text(text: str) -> set[UUID]:
    found: set[UUID] = set()
    for match in MEDIA_REF_PATTERN.finditer(text):
        try:
            found.add(UUID(match.group(1)))
        except ValueError:
            continue
    return found


def media_ids_in_fields(fields: object) -> set[UUID]:
    """Extract media ids from a stored note field envelope or a bare mapping."""
    if not isinstance(fields, Mapping):
        return set()
    values = fields.get("values")
    if not isinstance(values, Mapping):
        values = fields
    found: set[UUID] = set()
    for value in values.values():
        if isinstance(value, str):
            found.update(media_ids_in_text(value))
    return found


def rewrite_media_refs(text: str, mapping: Mapping[UUID, UUID]) -> str:
    """Replace archived media UUIDs inside ``media:<uuid>`` references."""

    def replace(match: re.Match[str]) -> str:
        try:
            original = UUID(match.group(1))
        except ValueError:
            return match.group(0)
        replacement = mapping.get(original)
        return f"media:{replacement}" if replacement is not None else match.group(0)

    return MEDIA_REF_PATTERN.sub(replace, text)


def rewrite_media_fields(
    fields: Mapping[str, object],
    mapping: Mapping[UUID, UUID],
) -> dict[str, object]:
    """Rewrite media references in a bare or enveloped field mapping."""
    if not mapping:
        return dict(fields)
    values = fields.get("values")
    if isinstance(values, Mapping):
        rewritten = {str(key): _rewrite_value(value, mapping) for key, value in values.items()}
        return {**fields, "values": rewritten}
    return {str(key): _rewrite_value(value, mapping) for key, value in fields.items()}


def _rewrite_value(value: object, mapping: Mapping[UUID, UUID]) -> object:
    return rewrite_media_refs(value, mapping) if isinstance(value, str) else value


@dataclass(frozen=True, slots=True)
class MediaMention:
    """One human-written hint around a media reference."""

    kind: MentionKind
    text: str


@dataclass(frozen=True, slots=True)
class MediaContextNote:
    """The part of a live note that media-tag suggestions may use."""

    note_id: UUID
    tags: tuple[str, ...]
    media_ids: frozenset[UUID]
    mentions: tuple[MediaMention, ...]


def _field_values(fields: object) -> tuple[str, ...]:
    if not isinstance(fields, Mapping):
        return ()
    values = fields.get("values")
    if not isinstance(values, Mapping):
        values = fields
    return tuple(value for value in values.values() if isinstance(value, str))


def _collapse(text: str) -> str:
    return " ".join(text.split())


def _nearby(text: str, start: int, end: int, radius: int) -> str:
    return _collapse(text[max(0, start - radius) : min(len(text), end + radius)])


def media_mentions_in_fields(
    fields: object,
    media_id: UUID,
    *,
    nearby_chars: int = 160,
    max_mentions: int = 6,
) -> tuple[MediaMention, ...]:
    """Collect alt/link labels and short windows around one media id."""
    if max_mentions <= 0:
        return ()
    reference = re.escape(str(media_id))
    image_pattern = re.compile(
        rf"!\[(?P<label>[^\]]*)\]\(\s*media:{reference}"
        r"(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)",
        re.IGNORECASE,
    )
    link_pattern = re.compile(
        rf"(?<!!)\[(?P<label>[^\]]*)\]\(\s*media:{reference}"
        r"(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)",
        re.IGNORECASE,
    )
    mentions: list[MediaMention] = []
    seen: set[tuple[MentionKind, str]] = set()

    def add(kind: MentionKind, text: str) -> None:
        collapsed = _collapse(text)
        if not collapsed:
            return
        key = (kind, collapsed.casefold())
        if key in seen:
            return
        seen.add(key)
        mentions.append(MediaMention(kind=kind, text=collapsed))

    for text in _field_values(fields):
        covered: list[tuple[int, int]] = []
        patterns: tuple[tuple[re.Pattern[str], MentionKind], ...] = (
            (image_pattern, "alt"),
            (link_pattern, "link"),
        )
        for pattern, kind in patterns:
            for match in pattern.finditer(text):
                covered.append(match.span())
                add(kind, match.group("label"))
                add("nearby", _nearby(text, match.start(), match.end(), nearby_chars))
        for match in MEDIA_REF_PATTERN.finditer(text):
            try:
                found = UUID(match.group(1))
            except ValueError:
                continue
            if found != media_id:
                continue
            if any(start <= match.start() and match.end() <= end for start, end in covered):
                continue
            add("nearby", _nearby(text, match.start(), match.end(), nearby_chars))
        if len(mentions) >= max_mentions:
            break

    return tuple(mentions[:max_mentions])


@dataclass(frozen=True, slots=True)
class MediaUsageReference:
    note_id: UUID
    title: str
    deck_id: UUID
    deck_path: str
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class MediaUsageReferencePage:
    items: tuple[MediaUsageReference, ...]
    total: int

