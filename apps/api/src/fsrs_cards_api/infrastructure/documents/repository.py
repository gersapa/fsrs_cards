"""SQLAlchemy repository for standalone documents."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, insert, select, update
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.documents.models import (
    Document,
    DocumentSummary,
)

from .models import document_tags, documents


def _document_from_row(
    mapping: Mapping[Any, Any],
    tags: tuple[str, ...],
) -> Document:
    return Document(
        document_id=mapping["document_id"],
        user_id=UserId(mapping["user_id"]),
        title=str(mapping["title"]),
        body=str(mapping["body"]),
        context=str(mapping["context"]),
        summary=str(mapping["summary"]),
        source=str(mapping["source"]),
        tags=tags,
        deleted_at=mapping["deleted_at"],
        created_at=mapping["created_at"],
        updated_at=mapping["updated_at"],
    )


class SqlDocumentRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _tags_for(
        self,
        user_id: UserId,
        document_ids: Sequence[UUID],
    ) -> dict[UUID, tuple[str, ...]]:
        if not document_ids:
            return {}
        rows = self._session.execute(
            select(
                document_tags.c.document_id,
                document_tags.c.tag,
            )
            .where(
                document_tags.c.user_id == user_id,
                document_tags.c.document_id.in_(document_ids),
            )
            .order_by(document_tags.c.tag)
        ).all()
        grouped: dict[UUID, list[str]] = {}
        for row in rows:
            grouped.setdefault(row.document_id, []).append(str(row.tag))
        return {key: tuple(values) for key, values in grouped.items()}

    def list_summaries(self, user_id: UserId) -> tuple[DocumentSummary, ...]:
        rows = self._session.execute(
            select(
                documents.c.document_id,
                documents.c.title,
                documents.c.context,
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
        tags = self._tags_for(
            user_id,
            [row.document_id for row in rows],
        )
        return tuple(
            DocumentSummary(
                document_id=row.document_id,
                title=str(row.title),
                context=str(row.context),
                tags=tags.get(row.document_id, ()),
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
        if row is None:
            return None
        tags = self._tags_for(user_id, [document_id]).get(document_id, ())
        return _document_from_row(row, tags)

    def add(self, document: Document) -> None:
        self._session.execute(
            insert(documents).values(
                document_id=document.document_id,
                user_id=document.user_id,
                title=document.title,
                body=document.body,
                context=document.context,
                summary=document.summary,
                source=document.source,
                deleted_at=document.deleted_at,
                created_at=document.created_at,
                updated_at=document.updated_at,
            )
        )
        self._insert_tags(document)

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
                context=document.context,
                summary=document.summary,
                source=document.source,
                deleted_at=document.deleted_at,
                updated_at=document.updated_at,
            )
        )
        self._session.execute(
            delete(document_tags).where(
                document_tags.c.user_id == document.user_id,
                document_tags.c.document_id == document.document_id,
            )
        )
        self._insert_tags(document)

    def _insert_tags(self, document: Document) -> None:
        if not document.tags:
            return
        self._session.execute(
            insert(document_tags),
            [
                {
                    "user_id": document.user_id,
                    "document_id": document.document_id,
                    "tag": tag,
                }
                for tag in document.tags
            ],
        )
