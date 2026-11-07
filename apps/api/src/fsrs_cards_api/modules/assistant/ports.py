"""Ports for the assistant proposal store."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.ports import ContentUnitOfWork

from .models import ProposalBatch, ProposalEvent, ProposalItem


class ProposalRepository(Protocol):
    def get_batch_by_client_request(
        self,
        user_id: UserId,
        client_request_id: str,
    ) -> ProposalBatch | None: ...

    def get_batch(
        self,
        user_id: UserId,
        batch_id: UUID,
    ) -> ProposalBatch | None: ...

    def list_batches(
        self,
        user_id: UserId,
        *,
        status: str | None = None,
        limit: int = 50,
    ) -> Sequence[ProposalBatch]: ...

    def list_items(
        self,
        user_id: UserId,
        batch_id: UUID,
    ) -> Sequence[ProposalItem]: ...

    def add_batch(self, batch: ProposalBatch) -> None: ...

    def save_batch(self, user_id: UserId, batch: ProposalBatch) -> None: ...

    def add_item(self, item: ProposalItem) -> None: ...

    def save_item(self, user_id: UserId, item: ProposalItem) -> None: ...

    def add_event(self, event: ProposalEvent) -> None: ...


class AssistantUnitOfWork(ContentUnitOfWork, Protocol):
    proposals: ProposalRepository
