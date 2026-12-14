"""HTTP API for the content Recycle Bin."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from fsrs_cards_api.modules.recycle_bin.models import (
    BlockedEntry,
    RecycleBinEntry,
)
from fsrs_cards_api.modules.recycle_bin.schemas import (
    RecycleBinBlockedOut,
    RecycleBinCardDefinitionIdsSchema,
    RecycleBinCountsOut,
    RecycleBinDocumentIdsSchema,
    RecycleBinEmptyOut,
    RecycleBinEntryOut,
    RecycleBinNoteIdsSchema,
    RecycleBinPageOut,
    RecycleBinPurgeOut,
    RecycleBinRestoreOut,
)
from fsrs_cards_api.modules.recycle_bin.service import RecycleBinService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["recycle-bin"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> RecycleBinService:
    return context.recycle_bin_service


ServiceDep = Annotated[RecycleBinService, Depends(_service)]


def _entry_out(entry: RecycleBinEntry) -> RecycleBinEntryOut:
    return RecycleBinEntryOut(
        kind=entry.kind,
        id=entry.entry_id,
        note_id=entry.note_id,
        card_id=entry.card_id,
        card_definition_id=entry.card_definition_id,
        title=entry.title,
        deck_id=entry.deck_id,
        deck_path=entry.deck_path,
        note_type_name=entry.note_type_name,
        template_name=entry.template_name,
        card_count=entry.card_count,
        deleted_at=entry.deleted_at,
        blocked_reason=entry.blocked_reason,
    )


def _blocked_out(blocked: BlockedEntry) -> RecycleBinBlockedOut:
    return RecycleBinBlockedOut(id=blocked.entry_id, reason=blocked.reason)


@router.get("/recycle-bin", response_model=RecycleBinPageOut)
def list_recycle_bin(
    user: UserDep,
    service: ServiceDep,
    kind: Literal["all", "notes", "cards", "documents"] = "all",
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> RecycleBinPageOut:
    page = service.list_entries(
        user,
        kind=kind,
        query=q,
        limit=limit,
        offset=offset,
    )
    return RecycleBinPageOut(
        entries=[_entry_out(entry) for entry in page.entries],
        total=page.total,
        counts=RecycleBinCountsOut(
            notes=page.note_count,
            cards=page.card_count,
            total=page.note_count + page.card_count + page.document_count,
            documents=page.document_count,
        ),
        limit=limit,
        offset=offset,
    )


@router.post("/recycle-bin/notes/restore", response_model=RecycleBinRestoreOut)
def restore_notes(
    payload: RecycleBinNoteIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinRestoreOut:
    outcome = service.restore_notes(user, payload.note_ids)
    return RecycleBinRestoreOut(
        restored=list(outcome.restored),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        restored_cards=outcome.restored_cards,
    )


@router.post("/recycle-bin/notes/purge", response_model=RecycleBinPurgeOut)
def purge_notes(
    payload: RecycleBinNoteIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinPurgeOut:
    outcome = service.purge_notes(user, payload.note_ids)
    return RecycleBinPurgeOut(
        purged=list(outcome.purged),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        purged_cards=outcome.purged_cards,
        review_logs_deleted=outcome.review_logs_deleted,
    )


@router.post("/recycle-bin/cards/restore", response_model=RecycleBinRestoreOut)
def restore_cards(
    payload: RecycleBinCardDefinitionIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinRestoreOut:
    outcome = service.restore_cards(user, payload.card_definition_ids)
    return RecycleBinRestoreOut(
        restored=list(outcome.restored),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        restored_cards=outcome.restored_cards,
    )


@router.post("/recycle-bin/cards/purge", response_model=RecycleBinPurgeOut)
def purge_cards(
    payload: RecycleBinCardDefinitionIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinPurgeOut:
    outcome = service.purge_cards(user, payload.card_definition_ids)
    return RecycleBinPurgeOut(
        purged=list(outcome.purged),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        purged_cards=outcome.purged_cards,
        review_logs_deleted=outcome.review_logs_deleted,
    )


@router.post("/recycle-bin/documents/restore", response_model=RecycleBinRestoreOut)
def restore_documents(
    payload: RecycleBinDocumentIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinRestoreOut:
    outcome = service.restore_documents(user, payload.document_ids)
    return RecycleBinRestoreOut(
        restored=list(outcome.restored),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        restored_cards=outcome.restored_cards,
    )


@router.post("/recycle-bin/documents/purge", response_model=RecycleBinPurgeOut)
def purge_documents(
    payload: RecycleBinDocumentIdsSchema,
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinPurgeOut:
    outcome = service.purge_documents(user, payload.document_ids)
    return RecycleBinPurgeOut(
        purged=list(outcome.purged),
        blocked=[_blocked_out(item) for item in outcome.blocked],
        missing=list(outcome.missing),
        purged_cards=outcome.purged_cards,
        review_logs_deleted=outcome.review_logs_deleted,
    )


@router.post("/recycle-bin/empty", response_model=RecycleBinEmptyOut)
def empty_recycle_bin(
    user: UserDep,
    service: ServiceDep,
) -> RecycleBinEmptyOut:
    outcome = service.empty(user)
    return RecycleBinEmptyOut(
        notes_purged=outcome.notes_purged,
        cards_purged=outcome.cards_purged,
        review_logs_deleted=outcome.review_logs_deleted,
        documents_purged=outcome.documents_purged,
    )
