"""HTTP API for assistant proposals and the AI Inbox summary."""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from fsrs_cards_api.modules.assistant.models import (
    CreateDeckProposalCommand,
    CreateMovesProposalCommand,
    CreateNoteProposal,
    CreateProposalBatchCommand,
    CreateTagProposalCommand,
    CreateUpdateProposalCommand,
    FieldRewrite,
    NewDeck,
    ProposalBatch,
    ProposalItem,
    SelectionScope,
)
from fsrs_cards_api.modules.assistant.schemas import (
    CreateDeckProposalSchema,
    CreateMoveProposalSchema,
    CreateProposalBatchSchema,
    CreateTagProposalSchema,
    CreateUpdateProposalSchema,
    InboxDeckOut,
    InboxSummaryOut,
    ProposalBatchOut,
    ProposalItemOut,
    SelectionNoteOut,
    SelectionPageOut,
    SelectionRequestSchema,
)
from fsrs_cards_api.modules.assistant.service import ProposalService
from fsrs_cards_api.modules.content.importance import validate_tier
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/assistant", tags=["assistant"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> ProposalService:
    return context.proposal_service


ServiceDep = Annotated[ProposalService, Depends(_service)]

ProposalStatusQuery = Literal[
    "pending",
    "needs_fix",
    "applied",
    "rejected",
    "undone",
    "failed",
]


def _item_out(item: ProposalItem) -> ProposalItemOut:
    return ProposalItemOut(
        item_id=item.item_id,
        ordinal=item.ordinal,
        kind=item.kind,
        status=item.status,
        label=item.label,
        target_note_id=item.target_note_id,
        target_deck_id=item.target_deck_id,
        target_note_type_id=item.target_note_type_id,
        content_hash=item.content_hash,
        payload=dict(item.payload),
        validation=dict(item.validation) if item.validation is not None else None,
        before=dict(item.before) if item.before is not None else None,
        result=dict(item.result) if item.result is not None else None,
    )


def batch_out(batch: ProposalBatch) -> ProposalBatchOut:
    counts: dict[str, int] = {}
    for item in batch.items:
        counts[item.status] = counts.get(item.status, 0) + 1
    return ProposalBatchOut(
        batch_id=batch.batch_id,
        kind=batch.kind,
        status=batch.status,
        title=batch.title,
        source_provider=batch.source_provider,
        source_model=batch.source_model,
        created_at=batch.created_at,
        decided_at=batch.decided_at,
        applied_at=batch.applied_at,
        error=batch.error,
        counts=counts,
        items=[_item_out(item) for item in batch.items],
    )


@router.post(
    "/proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_proposal(
    body: CreateProposalBatchSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    command = CreateProposalBatchCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "Note drafts")[:200],
        items=tuple(
            CreateNoteProposal(
                deck_id=item.deck_id,
                note_type_key=item.note_type,
                fields=dict(item.fields),
                tags=tuple(item.tags),
                importance_tier=validate_tier(item.importance_tier),
                retention_override=item.retention_override,
                label=item.label,
            )
            for item in body.items
        ),
        source_provider=body.source_provider,
        source_model=body.source_model,
        context_hash=body.context_hash,
        provenance_tag=body.provenance_tag,
    )
    return batch_out(service.create_batch(user_id, command))


@router.post("/selection", response_model=SelectionPageOut)
def get_selection(
    body: SelectionRequestSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> SelectionPageOut:
    page = service.get_selection(
        user_id,
        SelectionScope(
            note_ids=tuple(body.scope.note_ids),
            query=body.scope.query,
        ),
        offset=body.offset,
        limit=body.limit,
    )
    return SelectionPageOut(
        total=page.total,
        offset=page.offset,
        limit=page.limit,
        has_more=page.has_more,
        items=[
            SelectionNoteOut(
                note_id=item.note_id,
                note_type=item.note_type_key,
                deck_id=item.deck_id,
                preview=item.preview,
                tags=list(item.tags),
            )
            for item in page.items
        ],
    )


@router.post(
    "/tag-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_tag_proposal(
    body: CreateTagProposalSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    command = CreateTagProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        mode=body.mode,
        tags=tuple(body.tags),
        note_ids=tuple(body.note_ids or ()),
        query=body.query or "",
        selection=(
            SelectionScope(
                note_ids=tuple(body.selection.note_ids),
                query=body.selection.query,
            )
            if body.selection is not None
            else None
        ),
    )
    return batch_out(service.create_tag_batch(user_id, command))


@router.post(
    "/update-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_update_proposal(
    body: CreateUpdateProposalSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    command = CreateUpdateProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        items=tuple(
            FieldRewrite(
                note_id=item.note_id,
                fields=dict(item.fields),
                reason=item.reason,
            )
            for item in body.items
        ),
        selection=(
            SelectionScope(
                note_ids=tuple(body.selection.note_ids),
                query=body.selection.query,
            )
            if body.selection is not None
            else None
        ),
    )
    return batch_out(service.create_update_batch(user_id, command))


@router.post(
    "/deck-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_deck_proposal(
    body: CreateDeckProposalSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    command = CreateDeckProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        decks=tuple(
            NewDeck(
                key=deck.key,
                name=deck.name,
                parent_key=deck.parent_key,
                parent_id=deck.parent_id,
                preset_id=deck.preset_id,
            )
            for deck in body.decks
        ),
    )
    return batch_out(service.create_deck_batch(user_id, command))


@router.post(
    "/move-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_move_proposal(
    body: CreateMoveProposalSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    command = CreateMovesProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        deck_id=body.deck_id,
        note_ids=tuple(body.note_ids or ()),
        query=body.query or "",
        selection=(
            SelectionScope(
                note_ids=tuple(body.selection.note_ids),
                query=body.selection.query,
            )
            if body.selection is not None
            else None
        ),
    )
    return batch_out(service.create_move_batch(user_id, command))


@router.get("/proposals", response_model=list[ProposalBatchOut])
def list_proposals(
    user_id: UserDep,
    service: ServiceDep,
    status_filter: Annotated[
        ProposalStatusQuery | None,
        Query(alias="status"),
    ] = None,
    deck_id: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[ProposalBatchOut]:
    batches = service.list_batches(
        user_id,
        status=status_filter,
        deck_id=deck_id,
        limit=limit,
    )
    return [batch_out(batch) for batch in batches]


@router.get("/proposals/{batch_id}", response_model=ProposalBatchOut)
def get_proposal(
    batch_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    return batch_out(service.get_batch(user_id, batch_id))


@router.post(
    "/proposals/{batch_id}/approve",
    response_model=ProposalBatchOut,
)
def approve_proposal(
    batch_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    return batch_out(service.approve_batch(user_id, batch_id))


@router.post(
    "/proposals/{batch_id}/reject",
    response_model=ProposalBatchOut,
)
def reject_proposal(
    batch_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    return batch_out(service.reject_batch(user_id, batch_id))


@router.post(
    "/proposals/{batch_id}/undo",
    response_model=ProposalBatchOut,
)
def undo_proposal(
    batch_id: UUID,
    user_id: UserDep,
    service: ServiceDep,
) -> ProposalBatchOut:
    return batch_out(service.undo_batch(user_id, batch_id))


@router.get("/inbox/summary", response_model=InboxSummaryOut)
def inbox_summary(
    user_id: UserDep,
    service: ServiceDep,
) -> InboxSummaryOut:
    summary = service.inbox_summary(user_id)
    return InboxSummaryOut(
        pending_batches=summary.pending_batches,
        pending_items=summary.pending_items,
        by_deck=[
            InboxDeckOut(
                deck_id=row.deck_id,
                deck_name=row.deck_name,
                deck_path=row.deck_path,
                pending_items=row.pending_items,
                batch_ids=list(row.batch_ids),
            )
            for row in summary.by_deck
        ],
        by_kind=dict(summary.by_kind),
    )
