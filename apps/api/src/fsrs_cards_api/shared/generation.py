"""Process-local generation counter for derived read caches.

Any committed transaction can change note content. Derived caches key their
entries on this counter and rebuild after a write without needing to know which
table changed. Read-only units of work never commit (they roll back on close),
so polling a cached read does not invalidate it.
"""

from __future__ import annotations

import threading
from typing import Any

from sqlalchemy import event
from sqlalchemy.engine import Engine

_generation = 0
_retrieval_generation = 0
_lock = threading.Lock()


def library_generation() -> int:
    """Monotonic counter bumped by every committed transaction."""
    return _generation


def retrieval_generation() -> int:
    """Counter bumped only by writes that change note retrieval content.

    Card state, sessions, reviews, plans, and settings do not change a note's
    retrieval signature, so they must not invalidate that cache.
    """
    return _retrieval_generation


def bump_retrieval_generation() -> None:
    global _retrieval_generation
    with _lock:
        _retrieval_generation += 1


def _bump_generation(_connection: Any) -> None:
    global _generation
    with _lock:
        _generation += 1


def install_generation_listener(engine: Engine) -> None:
    event.listen(engine, "commit", _bump_generation)
