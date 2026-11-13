"""Canonical note-tag normalization and size limits.

Tags are one full nested path per row (`uworld::step1::biochemistry`), stored
lowercased and NFC-normalized. The limits are deliberately generous for
nested tags while staying safe for the `(user_id, name)` unique index on
PostgreSQL: 512 characters is below the btree entry limit even for 4-byte
UTF-8 characters.
"""

from __future__ import annotations

from collections.abc import Iterable

from .errors import InvalidNote
from .hashing import canonical_tag

MAX_TAG_LENGTH = 512
MAX_TAGS_PER_NOTE = 1_000
MAX_TAGS_BYTES = 65_536


def normalize_note_tags(tags: Iterable[str]) -> tuple[str, ...]:
    """Return sorted canonical tags after enforcing the per-tag and per-note caps."""
    canonical = sorted(
        {canonical_tag(tag) for tag in tags if tag.strip()}
    )
    for tag in canonical:
        if len(tag) > MAX_TAG_LENGTH:
            raise InvalidNote(
                f"tags must be at most {MAX_TAG_LENGTH} characters"
            )
    if len(canonical) > MAX_TAGS_PER_NOTE:
        raise InvalidNote(
            f"a note may carry at most {MAX_TAGS_PER_NOTE:,} tags"
        )
    total = sum(len(tag.encode("utf-8")) for tag in canonical)
    if total > MAX_TAGS_BYTES:
        raise InvalidNote("a note's tags must total at most 64 KiB")
    return tuple(canonical)
