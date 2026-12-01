"""Bounded, process-local memoization for completed simulator work."""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Callable, Hashable
from threading import Lock
from typing import Generic, TypeVar

T = TypeVar("T")


class SimulationCache(Generic[T]):
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.entries: OrderedDict[Hashable, T] = OrderedDict()
        self.lock = Lock()

    def get(
        self,
        key: Hashable,
        compute: Callable[[], T],
        *,
        on_hit: Callable[[], None] | None = None,
    ) -> T:
        with self.lock:
            if key in self.entries:
                self.entries.move_to_end(key)
                value = self.entries[key]
                found = True
            else:
                found = False
        if found:
            if on_hit is not None:
                on_hit()
            return value
        value = compute()
        with self.lock:
            self.entries[key] = value
            self.entries.move_to_end(key)
            if len(self.entries) > self.limit:
                self.entries.popitem(last=False)
        return value


__all__ = ["SimulationCache"]
