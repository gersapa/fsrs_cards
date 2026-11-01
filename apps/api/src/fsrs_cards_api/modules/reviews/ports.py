"""Review-module ports for application services."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId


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
