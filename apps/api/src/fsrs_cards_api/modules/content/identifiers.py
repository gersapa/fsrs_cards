"""Stable, time-ordered identifiers for content records.

Notes use UUID v7 (RFC 9562): the high 48 bits are a millisecond timestamp and
the remaining bits are a monotonic counter plus randomness. The counter keeps
values generated in the same millisecond ordered, which is useful for change
logs and future synchronization.
"""

from __future__ import annotations

import os
import threading
import time
from uuid import UUID

_LOCK = threading.Lock()
_LAST_MS = 0
_COUNTER = 0


def uuid7() -> UUID:
    """Return a monotonic UUID v7."""
    global _LAST_MS, _COUNTER
    with _LOCK:
        now_ms = time.time_ns() // 1_000_000
        if now_ms > _LAST_MS:
            _LAST_MS = now_ms
            _COUNTER = int.from_bytes(os.urandom(2), "big") & 0x0FFF
        else:
            _COUNTER = (_COUNTER + 1) & 0x0FFF
            if _COUNTER == 0:
                _LAST_MS += 1
            now_ms = _LAST_MS
        value = (
            ((now_ms & 0xFFFFFFFFFFFF) << 80)
            | (0x7 << 76)
            | (_COUNTER << 64)
            | (0b10 << 62)
            | (int.from_bytes(os.urandom(8), "big") & ((1 << 62) - 1))
        )
        return UUID(int=value)


def new_note_guid() -> str:
    """The canonical text form stored in ``notes.guid``."""
    return str(uuid7())


def is_uuid7(value: str) -> bool:
    try:
        parsed = UUID(value)
    except (ValueError, AttributeError):
        return False
    return parsed.version == 7 and parsed.variant == "specified in RFC 4122"
