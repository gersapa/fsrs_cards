"""SQLAlchemy repository for standalone documents and their folder tree."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, insert, select, update
from sqlalchemy.orm import Session

from fsrs_cards_api.modules.documents.models import (
    Document,
    DocumentFolder,
    DocumentSummary,
)

from .models import document_folders, document_tags, documents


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
        comments=str(mapping["comments"]),
        source=str(mapping["source"]),
        folder_id=mapping["folder_id"],
        tags=tags,
        deleted_at=mapping["deleted_at"],
        created_at=mapping["created_at"],
        updated_at=mapping["updated_at"],
    )


def _folder_from_row(mapping: Mapping[Any, Any]) -> DocumentFolder:
    return DocumentFolder(
        folder_id=mapping["folder_id"],
        user_id=UserId(mapping["user_id"]),
        parent_id=mapping["parent_id"],
        name=str(mapping["name"]),
        position=int(mapping["position"]),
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
                documents.c.folder_id,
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
                folder_id=row.folder_id,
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
                comments=document.comments,
                source=document.source,
                folder_id=document.folder_id,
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
                comments=document.comments,
                source=document.source,
                folder_id=document.folder_id,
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

    def list_folders(self, user_id: UserId) -> tuple[DocumentFolder, ...]:
        rows = (
            self._session.execute(
                select(document_folders)
                .where(document_folders.c.user_id == user_id)
                .order_by(
                    document_folders.c.position,
                    document_folders.c.created_at,
                    document_folders.c.folder_id,
                )
            )
            .mappings()
            .all()
        )
        return tuple(_folder_from_row(row) for row in rows)

    def get_folder(
        self,
        user_id: UserId,
        folder_id: UUID,
    ) -> DocumentFolder | None:
        row = (
            self._session.execute(
                select(document_folders).where(
                    document_folders.c.user_id == user_id,
                    document_folders.c.folder_id == folder_id,
                )
            )
            .mappings()
            .first()
        )
        return None if row is None else _folder_from_row(row)

    def add_folder(self, folder: DocumentFolder) -> None:
        self._session.execute(
            insert(document_folders).values(
                folder_id=folder.folder_id,
                user_id=folder.user_id,
                parent_id=folder.parent_id,
                name=folder.name,
                position=folder.position,
                created_at=folder.created_at,
                updated_at=folder.updated_at,
            )
        )

    def save_folder(self, folder: DocumentFolder) -> None:
        self._session.execute(
            update(document_folders)
            .where(
                document_folders.c.user_id == folder.user_id,
                document_folders.c.folder_id == folder.folder_id,
            )
            .values(
                parent_id=folder.parent_id,
                name=folder.name,
                position=folder.position,
                updated_at=folder.updated_at,
            )
        )

    def delete_folder(self, user_id: UserId, folder_id: UUID) -> None:
        self._session.execute(
            delete(document_folders).where(
                document_folders.c.user_id == user_id,
                document_folders.c.folder_id == folder_id,
            )
        )

    def move_documents(
        self,
        user_id: UserId,
        *,
        from_folder_id: UUID,
        to_folder_id: UUID | None,
        updated_at: datetime,
    ) -> None:
        self._session.execute(
            update(documents)
            .where(
                documents.c.user_id == user_id,
                documents.c.folder_id == from_folder_id,
            )
            .values(
                folder_id=to_folder_id,
                updated_at=updated_at,
            )
        )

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
