"""SQLAlchemy repository for standalone documents."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.documents.models import (
    Document,
    DocumentSummary,
)

from .models import documents


def _document_from_row(mapping: Mapping[Any, Any]) -> Document:
    return Document(
        document_id=mapping["document_id"],
        user_id=UserId(mapping["user_id"]),
        title=str(mapping["title"]),
        body=str(mapping["body"]),
        deleted_at=mapping["deleted_at"],
        created_at=mapping["created_at"],
        updated_at=mapping["updated_at"],
    )


class SqlDocumentRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_summaries(self, user_id: UserId) -> tuple[DocumentSummary, ...]:
        rows = self._session.execute(
            select(
                documents.c.document_id,
                documents.c.title,
                documents.c.created_at,
                documents.c.updated_at,
            )
            .where(
                documents.c.user_id == user_id,
                documents.c.deleted_at.is_(None),
            )
            .order_by(
                documents.c.updated_at.desc(),
                documents.c.document_id,
            )
        ).all()
        return tuple(
            DocumentSummary(
                document_id=row.document_id,
                title=str(row.title),
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        )

    def get(self, user_id: UserId, document_id: UUID) -> Document | None:
        row = (
            self._session.execute(
                select(documents).where(
                    documents.c.user_id == user_id,
                    documents.c.document_id == document_id,
                )
            )
            .mappings()
            .first()
        )
        return None if row is None else _document_from_row(row)

    def add(self, document: Document) -> None:
        self._session.execute(
            insert(documents).values(
                document_id=document.document_id,
                user_id=document.user_id,
                title=document.title,
                body=document.body,
                deleted_at=document.deleted_at,
                created_at=document.created_at,
                updated_at=document.updated_at,
            )
        )

    def save(self, document: Document) -> None:
        self._session.execute(
            update(documents)
            .where(
                documents.c.user_id == document.user_id,
                documents.c.document_id == document.document_id,
            )
            .values(
                title=document.title,
                body=document.body,
                deleted_at=document.deleted_at,
                updated_at=document.updated_at,
            )
        )
