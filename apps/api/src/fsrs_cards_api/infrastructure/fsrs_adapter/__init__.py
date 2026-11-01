"""fsrs-core persistence adapter over SQLite.

Application code depends on the fsrs-core ports; only this package knows the
concrete tables. py-fsrs itself stays inside ``fsrs_core``.
"""

from __future__ import annotations

from .unit_of_work import SqlUnitOfWork, SqlUnitOfWorkFactory

__all__ = ["SqlUnitOfWork", "SqlUnitOfWorkFactory"]
