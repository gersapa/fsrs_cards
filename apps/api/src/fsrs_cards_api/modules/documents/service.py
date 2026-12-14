"""Document CRUD service; single-table operations over the user's library."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.documents.repository import (
    SqlDocumentRepository,
)

from .errors import DocumentNotFound
from .models import (
    Document,
    DocumentSummary,
    validate_body,
    validate_title,
)
from .ports import DocumentRepository


class DocumentsService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
        repository_factory: Callable[[Session], DocumentRepository] = (
            SqlDocumentRepository
        ),
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._repository_factory = repository_factory

    def list_documents(self, user_id: UserId) -> tuple[DocumentSummary, ...]:
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            return repository.list_summaries(user_id)

    def create_document(
        self,
        user_id: UserId,
        *,
        title: str = "",
        body: str = "",
    ) -> Document:
        validate_title(title)
        validate_body(body)
        now = self._clock.now_utc()
        document = Document(
            document_id=uuid4(),
            user_id=user_id,
            title=title,
            body=body,
            deleted_at=None,
            created_at=now,
            updated_at=now,
        )
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            repository.add(document)
            session.commit()
        return document

    def get_document(self, user_id: UserId, document_id: UUID) -> Document:
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            document = repository.get(user_id, document_id)
        if document is None or document.deleted_at is not None:
            raise DocumentNotFound()
        return document

    def update_document(
        self,
        user_id: UserId,
        document_id: UUID,
        *,
        title: str | None = None,
        body: str | None = None,
    ) -> Document:
        if title is not None:
            validate_title(title)
        if body is not None:
            validate_body(body)
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            document = repository.get(user_id, document_id)
            if document is None or document.deleted_at is not None:
                raise DocumentNotFound()
            updated = replace(
                document,
                title=document.title if title is None else title,
                body=document.body if body is None else body,
                updated_at=self._clock.now_utc(),
            )
            repository.save(updated)
            session.commit()
        return updated

    def delete_document(self, user_id: UserId, document_id: UUID) -> None:
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            document = repository.get(user_id, document_id)
            if document is None or document.deleted_at is not None:
                raise DocumentNotFound()
            now = self._clock.now_utc()
            repository.save(
                replace(document, deleted_at=now, updated_at=now)
            )
            session.commit()
