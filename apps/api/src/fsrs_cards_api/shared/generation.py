"""Process-local generation counter for derived read caches.

Any committed transaction can change note content. Derived caches key their
entries on this counter and rebuild after a write without needing to know which
table changed. Read-only units of work never commit (they roll back on close),
so polling a cached read does not invalidate it.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import event
from sqlalchemy.engine import Engine

_generation = 0


def library_generation() -> int:
    """Monotonic counter bumped by every committed transaction."""
    return _generation


def _bump_generation(_connection: Any) -> None:
    global _generation
    _generation += 1


def install_generation_listener(engine: Engine) -> None:
    event.listen(engine, "commit", _bump_generation)
