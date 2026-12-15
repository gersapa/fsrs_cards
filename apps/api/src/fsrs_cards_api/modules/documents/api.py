"""HTTP API for standalone ad hoc documents."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status

from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

from .models import Document, DocumentSummary
from .schemas import (
    DocumentCreateSchema,
    DocumentOut,
    DocumentSummaryOut,
    DocumentUpdateSchema,
)
from .service import DocumentsService

router = APIRouter(prefix="/v1/documents", tags=["documents"])
UserDep = LocalUserDep


def _service(context: ContextDep) -> DocumentsService:
    return context.documents_service


ServiceDep = Annotated[DocumentsService, Depends(_service)]


def _summary_out(summary: DocumentSummary) -> DocumentSummaryOut:
    return DocumentSummaryOut(
        document_id=summary.document_id,
        title=summary.title,
        context=summary.context,
        tags=list(summary.tags),
        created_at=summary.created_at,
        updated_at=summary.updated_at,
    )


def _document_out(document: Document) -> DocumentOut:
    return DocumentOut(
        document_id=document.document_id,
        title=document.title,
        body=document.body,
        context=document.context,
        summary=document.summary,
        source=document.source,
        tags=list(document.tags),
        created_at=document.created_at,
        updated_at=document.updated_at,
    )


@router.get("", response_model=list[DocumentSummaryOut])
def list_documents(
    user: UserDep,
    service: ServiceDep,
) -> list[DocumentSummaryOut]:
    return [_summary_out(item) for item in service.list_documents(user)]


@router.post(
    "",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
)
def create_document(
    payload: DocumentCreateSchema,
    user: UserDep,
    service: ServiceDep,
) -> DocumentOut:
    return _document_out(
        service.create_document(
            user,
            title=payload.title,
            body=payload.body,
            context=payload.context,
            summary=payload.summary,
            source=payload.source,
            tags=payload.tags,
        )
    )


@router.get("/{document_id}", response_model=DocumentOut)
def get_document(
    document_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> DocumentOut:
    return _document_out(service.get_document(user, document_id))


@router.patch("/{document_id}", response_model=DocumentOut)
def update_document(
    document_id: UUID,
    payload: DocumentUpdateSchema,
    user: UserDep,
    service: ServiceDep,
) -> DocumentOut:
    return _document_out(
        service.update_document(
            user,
            document_id,
            title=payload.title,
            body=payload.body,
            context=payload.context,
            summary=payload.summary,
            source=payload.source,
            tags=payload.tags,
        )
    )


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    document_id: UUID,
    user: UserDep,
    service: ServiceDep,
) -> Response:
    service.delete_document(user, document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
