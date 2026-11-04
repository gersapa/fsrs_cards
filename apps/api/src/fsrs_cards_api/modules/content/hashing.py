"""Canonical content hashing for stable note versions.

Only master-controlled content is hashed: the note type key, every note field,
and the note's tags. Deck membership, priority, retention, card state, and
review history are excluded, so moving a note or changing its scheduling never
looks like a new content revision.

The serialization is versioned and deterministic:
- UTF-8 JSON with no insignificant whitespace;
- fields sorted by name (so reordering a note type's fields does not matter);
- field values normalized to Unicode NFC;
- tags normalized to ``trim().lower()`` and sorted, duplicates removed.
"""

from __future__ import annotations

import hashlib
import json
import unicodedata
from collections.abc import Mapping, Sequence

HASH_SCHEMA_VERSION = 1


def canonical_tag(name: str) -> str:
    return unicodedata.normalize("NFC", name.strip().lower())


def note_content_hash(
    note_type_key: str,
    fields: Mapping[str, str],
    tags: Sequence[str],
) -> str:
    payload = {
        "hash_schema_version": HASH_SCHEMA_VERSION,
        "note_type": note_type_key,
        "fields": [
            [name, unicodedata.normalize("NFC", fields[name])]
            for name in sorted(fields)
        ],
        "tags": sorted(
            {canonical_tag(tag) for tag in tags if tag.strip()}
        ),
    }
    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=False,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
