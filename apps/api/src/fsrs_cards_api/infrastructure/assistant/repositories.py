"""SQL adapters for assistant proposal batches, items, and events."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.assistant.models import (
    ProposalBatch,
    ProposalEvent,
    ProposalItem,
)

from .models import (
    assistant_proposal_batches,
    assistant_proposal_events,
    assistant_proposal_items,
)


def _batch_from_row(
    row: Mapping[str, Any],
    items: Sequence[ProposalItem],
) -> ProposalBatch:
    return ProposalBatch(
        batch_id=row["batch_id"],
        user_id=row["user_id"],
        client_request_id=str(row["client_request_id"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        title=str(row["title"]),
        source_provider=row["source_provider"],
        source_model=row["source_model"],
        context_hash=row["context_hash"],
        created_at=row["created_at"],
        decided_at=row["decided_at"],
        applied_at=row["applied_at"],
        error=row["error"],
        items=tuple(items),
    )


def _item_from_row(row: Mapping[str, Any]) -> ProposalItem:
    return ProposalItem(
        item_id=row["item_id"],
        batch_id=row["batch_id"],
        user_id=row["user_id"],
        ordinal=int(row["ordinal"]),
        kind=str(row["kind"]),
        status=str(row["status"]),
        payload=dict(row["payload"] or {}),
        validation=dict(row["validation"]) if row["validation"] is not None else None,
        before=dict(row["before"]) if row["before"] is not None else None,
        result=dict(row["result"]) if row["result"] is not None else None,
        target_note_id=row["target_note_id"],
        target_deck_id=row["target_deck_id"],
        target_note_type_id=row["target_note_type_id"],
        label=row["label"],
        content_hash=row["content_hash"],
        created_at=row["created_at"],
        decided_at=row["decided_at"],
    )


class SqlProposalRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _batch_row(
        self,
        user_id: UserId,
        condition: Any,
    ) -> Mapping[str, Any] | None:
        row = self._session.execute(
            select(assistant_proposal_batches).where(
                assistant_proposal_batches.c.user_id == user_id,
                condition,
            )
        ).mappings().first()
        return dict(row) if row is not None else None

    def _items(self, user_id: UserId, batch_id: UUID) -> tuple[ProposalItem, ...]:
        rows = self._session.execute(
            select(assistant_proposal_items)
            .where(
                assistant_proposal_items.c.user_id == user_id,
                assistant_proposal_items.c.batch_id == batch_id,
            )
            .order_by(assistant_proposal_items.c.ordinal)
        ).mappings().all()
        return tuple(_item_from_row(dict(row)) for row in rows)

    def get_batch(
        self,
        user_id: UserId,
        batch_id: UUID,
    ) -> ProposalBatch | None:
        row = self._batch_row(
            user_id,
            assistant_proposal_batches.c.batch_id == batch_id,
        )
        if row is None:
            return None
        return _batch_from_row(row, self._items(user_id, batch_id))

    def get_batch_by_client_request(
        self,
        user_id: UserId,
        client_request_id: str,
    ) -> ProposalBatch | None:
        row = self._batch_row(
            user_id,
            assistant_proposal_batches.c.client_request_id == client_request_id,
        )
        if row is None:
            return None
        return _batch_from_row(
            row,
            self._items(user_id, row["batch_id"]),
        )

    def list_batches(
        self,
        user_id: UserId,
        *,
        status: str | None = None,
        limit: int = 50,
    ) -> Sequence[ProposalBatch]:
        if limit <= 0:
            return ()
        conditions = [assistant_proposal_batches.c.user_id == user_id]
        if status is not None:
            conditions.append(assistant_proposal_batches.c.status == status)
        rows = self._session.execute(
            select(assistant_proposal_batches)
            .where(*conditions)
            .order_by(assistant_proposal_batches.c.created_at.desc())
            .limit(limit)
        ).mappings().all()
        return tuple(
            _batch_from_row(dict(row), self._items(user_id, row["batch_id"]))
            for row in rows
        )

    def list_items(
        self,
        user_id: UserId,
        batch_id: UUID,
    ) -> Sequence[ProposalItem]:
        return self._items(user_id, batch_id)

    def add_batch(self, batch: ProposalBatch) -> None:
        self._session.execute(
            assistant_proposal_batches.insert().values(
                batch_id=batch.batch_id,
                user_id=batch.user_id,
                client_request_id=batch.client_request_id,
                kind=batch.kind,
                status=batch.status,
                title=batch.title,
                source_provider=batch.source_provider,
                source_model=batch.source_model,
                context_hash=batch.context_hash,
                created_at=batch.created_at,
                decided_at=batch.decided_at,
                applied_at=batch.applied_at,
                error=batch.error,
            )
        )

    def save_batch(self, user_id: UserId, batch: ProposalBatch) -> None:
        self._session.execute(
            assistant_proposal_batches.update()
            .where(
                assistant_proposal_batches.c.user_id == user_id,
                assistant_proposal_batches.c.batch_id == batch.batch_id,
            )
            .values(
                status=batch.status,
                decided_at=batch.decided_at,
                applied_at=batch.applied_at,
                error=batch.error,
            )
        )

    def add_item(self, item: ProposalItem) -> None:
        self._session.execute(
            assistant_proposal_items.insert().values(
                item_id=item.item_id,
                batch_id=item.batch_id,
                user_id=item.user_id,
                ordinal=item.ordinal,
                kind=item.kind,
                status=item.status,
                target_note_id=item.target_note_id,
                target_deck_id=item.target_deck_id,
                target_note_type_id=item.target_note_type_id,
                label=item.label,
                payload=dict(item.payload),
                validation=dict(item.validation) if item.validation is not None else None,
                before=dict(item.before) if item.before is not None else None,
                result=dict(item.result) if item.result is not None else None,
                content_hash=item.content_hash,
                created_at=item.created_at,
                decided_at=item.decided_at,
            )
        )

    def save_item(self, user_id: UserId, item: ProposalItem) -> None:
        self._session.execute(
            assistant_proposal_items.update()
            .where(
                assistant_proposal_items.c.user_id == user_id,
                assistant_proposal_items.c.item_id == item.item_id,
            )
            .values(
                status=item.status,
                validation=dict(item.validation) if item.validation is not None else None,
                before=dict(item.before) if item.before is not None else None,
                result=dict(item.result) if item.result is not None else None,
                target_note_id=item.target_note_id,
                target_deck_id=item.target_deck_id,
                target_note_type_id=item.target_note_type_id,
                content_hash=item.content_hash,
                decided_at=item.decided_at,
            )
        )

    def add_event(self, event: ProposalEvent) -> None:
        self._session.execute(
            assistant_proposal_events.insert().values(
                event_id=event.event_id,
                user_id=event.user_id,
                batch_id=event.batch_id,
                item_id=event.item_id,
                event=event.event,
                detail=dict(event.detail) if event.detail is not None else None,
                created_at=event.created_at,
            )
        )
