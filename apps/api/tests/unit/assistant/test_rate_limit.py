"""Proposal creation is bounded per user and hour."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import UUID, uuid4

import pytest

from fsrs_cards_api.modules.assistant.errors import ProposalRateLimited
from fsrs_cards_api.modules.assistant.models import (
    CreateNoteProposal,
    CreateProposalBatchCommand,
    ProposalBatch,
)
from fsrs_cards_api.modules.assistant.service import (
    MAX_BATCHES_PER_HOUR,
    ProposalService,
)


@dataclass
class _Clock:
    now: datetime

    def now_utc(self) -> datetime:
        return self.now


class _ProposalRepository:
    def __init__(self, batches: tuple[ProposalBatch, ...]) -> None:
        self._batches = batches

    def get_batch_by_client_request(
        self,
        user_id: UUID,
        client_request_id: str,
    ) -> None:
        return None

    def list_batches(
        self,
        user_id: UUID,
        *,
        status: str | None = None,
        limit: int = 50,
    ) -> tuple[ProposalBatch, ...]:
        return self._batches[:limit]


class _UnitOfWork:
    def __init__(self, batches: tuple[ProposalBatch, ...]) -> None:
        self.proposals = _ProposalRepository(batches)

    def __enter__(self) -> _UnitOfWork:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def commit(self) -> None:
        return None


def _batch(user_id: UUID, created_at: datetime) -> ProposalBatch:
    return ProposalBatch(
        batch_id=uuid4(),
        user_id=user_id,
        client_request_id=str(uuid4()),
        kind="create_notes",
        status="pending",
        title="Draft",
        source_provider=None,
        source_model=None,
        context_hash=None,
        created_at=created_at,
        decided_at=None,
        applied_at=None,
        error=None,
    )


def test_hourly_batch_cap_trips() -> None:
    now = datetime(2026, 11, 4, 12, 0, tzinfo=UTC)
    user_id = uuid4()
    recent = tuple(
        _batch(user_id, now - timedelta(minutes=5))
        for _ in range(MAX_BATCHES_PER_HOUR)
    )
    service = ProposalService(
        lambda: _UnitOfWork(recent),
        content=cast(Any, object()),
        clock=_Clock(now),
    )
    command = CreateProposalBatchCommand(
        client_request_id=str(uuid4()),
        title="More drafts",
        items=(
            CreateNoteProposal(
                deck_id=uuid4(),
                note_type_key="basic",
                fields={"front": "Q", "back": "A"},
            ),
        ),
    )
    with pytest.raises(ProposalRateLimited) as raised:
        service.create_batch(user_id, command)
    assert raised.value.per_hour == MAX_BATCHES_PER_HOUR


def test_old_batches_do_not_count() -> None:
    now = datetime(2026, 11, 4, 12, 0, tzinfo=UTC)
    user_id = uuid4()
    old = tuple(
        _batch(user_id, now - timedelta(hours=2))
        for _ in range(MAX_BATCHES_PER_HOUR)
    )
    uow = _UnitOfWork(old)
    service = ProposalService(
        lambda: uow,
        content=cast(Any, object()),
        clock=_Clock(now),
    )
    # Only the rate gate is under test: the fake repository raises AttributeError
    # once drafting starts, proving the gate let the call through.
    with pytest.raises(AttributeError):
        service.create_batch(
            user_id,
            CreateProposalBatchCommand(
                client_request_id=str(uuid4()),
                title="More drafts",
                items=(
                    CreateNoteProposal(
                        deck_id=uuid4(),
                        note_type_key="basic",
                        fields={"front": "Q", "back": "A"},
                    ),
                ),
            ),
        )
