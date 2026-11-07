"""fsrs-full persistence adapter over SQLite.

Application code depends on the fsrs_core ports; only this package knows the
concrete tables. The Rust scheduler and optimizer stay inside fsrs-full.
"""

from __future__ import annotations

from .unit_of_work import SqlUnitOfWork, SqlUnitOfWorkFactory

__all__ = ["SqlUnitOfWork", "SqlUnitOfWorkFactory"]
