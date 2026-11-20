"""Review-module ports for application services."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .models import ReviewUndoSnapshot


class StalenessNotifier(Protocol):
    """Called after an ahead/filtered review; the planning module decides staleness."""

    def on_review(
        self,
        user_id: UserId,
        card_id: UUID,
        source_kind: str,
        original_due: datetime,
        at: datetime,
    ) -> None: ...


class ReviewUndoRepository(Protocol):
    """Undo-only access to the pre-review snapshot and the review log row."""

    def get_snapshot(
        self,
        user_id: UserId,
        log_id: UUID,
    ) -> ReviewUndoSnapshot | None: ...

    def set_leech_action(
        self,
        user_id: UserId,
        log_id: UUID,
        action: str | None,
    ) -> None: ...

    def delete_review(
        self,
        user_id: UserId,
        log_id: UUID,
    ) -> bool:
        """Remove the log (and its snapshot); refresh derived card statistics."""
        ...
