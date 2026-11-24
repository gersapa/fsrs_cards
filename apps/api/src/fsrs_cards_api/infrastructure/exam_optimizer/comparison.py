"""App-owned constants for the read-only four-policy comparison surface.

The optimizer package may be imported only inside this adapter package, so the
canonical default policy list is re-exported here for the API module.
"""

from __future__ import annotations

from fsrs_exam_optimizer import ALL_POLICIES

DEFAULT_COMPARISON_POLICIES: tuple[str, ...] = tuple(
    policy.value for policy in ALL_POLICIES
)

__all__ = ["DEFAULT_COMPARISON_POLICIES"]
