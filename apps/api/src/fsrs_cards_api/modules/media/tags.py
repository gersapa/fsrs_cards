"""Canonical media tags.

Media tags are plain labels, not a separate entity. They share note-tag
normalization: Unicode NFC, collapsed whitespace, casefolded for matching, and
bounded so a companion row stays small.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Iterable

from .errors import InvalidMediaTag

MAX_MEDIA_TAG_LENGTH = 64
MAX_MEDIA_TAGS = 32


def canonical_tag(value: str) -> str:
    if any(not character.isprintable() for character in value):
        raise InvalidMediaTag("A tag cannot contain control characters.")
    tag = unicodedata.normalize("NFC", " ".join(value.split())).casefold()
    if not tag:
        raise InvalidMediaTag("A tag cannot be empty.")
    if len(tag) > MAX_MEDIA_TAG_LENGTH:
        raise InvalidMediaTag(
            f"A tag must be {MAX_MEDIA_TAG_LENGTH} characters or fewer."
        )
    return tag


def normalize_tags(values: Iterable[str]) -> tuple[str, ...]:
    """Normalize, drop blanks, deduplicate, and sort; enforce the per-item cap."""
    tags: set[str] = set()
    for value in values:
        if not value.strip():
            continue
        tags.add(canonical_tag(value))
    if len(tags) > MAX_MEDIA_TAGS:
        raise InvalidMediaTag(
            f"A media item can have at most {MAX_MEDIA_TAGS} tags."
        )
    return tuple(sorted(tags))
