"""Document CRUD and independent folder-tree service."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Sequence
from dataclasses import replace
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.documents.repository import (
    SqlDocumentRepository,
)

from .errors import (
    DocumentFolderNotFound,
    DocumentNotFound,
    InvalidDocumentFolder,
)
from .models import (
    Document,
    DocumentFolder,
    DocumentSummary,
    normalize_tags,
    validate_body,
    validate_comments,
    validate_context,
    validate_folder_name,
    validate_source,
    validate_summary,
    validate_title,
)
from .ports import DocumentRepository


def _ordered_siblings(
    folders: Sequence[DocumentFolder],
    parent_id: UUID | None,
    *,
    exclude: UUID | None = None,
) -> list[DocumentFolder]:
    return sorted(
        (
            folder
            for folder in folders
            if folder.parent_id == parent_id and folder.folder_id != exclude
        ),
        key=lambda folder: (
            folder.position,
            folder.created_at,
            str(folder.folder_id),
        ),
    )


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
        context: str = "",
        summary: str = "",
        comments: str = "",
        source: str = "",
        tags: Iterable[str] = (),
        folder_id: UUID | None = None,
    ) -> Document:
        validate_title(title)
        validate_body(body)
        validate_context(context)
        validate_summary(summary)
        validate_comments(comments)
        validate_source(source)
        canonical_tags = normalize_tags(tags)
        now = self._clock.now_utc()
        document = Document(
            document_id=uuid4(),
            user_id=user_id,
            title=title,
            body=body,
            context=context,
            summary=summary,
            comments=comments,
            source=source,
            folder_id=folder_id,
            tags=canonical_tags,
            deleted_at=None,
            created_at=now,
            updated_at=now,
        )
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            if folder_id is not None:
                self._require_folder(repository, user_id, folder_id)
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
        context: str | None = None,
        summary: str | None = None,
        comments: str | None = None,
        source: str | None = None,
        tags: Iterable[str] | None = None,
        folder_id: UUID | None = None,
        change_folder: bool = False,
    ) -> Document:
        if title is not None:
            validate_title(title)
        if body is not None:
            validate_body(body)
        if context is not None:
            validate_context(context)
        if summary is not None:
            validate_summary(summary)
        if comments is not None:
            validate_comments(comments)
        if source is not None:
            validate_source(source)
        canonical_tags = None if tags is None else normalize_tags(tags)
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            document = repository.get(user_id, document_id)
            if document is None or document.deleted_at is not None:
                raise DocumentNotFound()
            if change_folder and folder_id is not None:
                self._require_folder(repository, user_id, folder_id)
            updated = replace(
                document,
                title=document.title if title is None else title,
                body=document.body if body is None else body,
                context=document.context if context is None else context,
                summary=document.summary if summary is None else summary,
                comments=document.comments if comments is None else comments,
                source=document.source if source is None else source,
                folder_id=(
                    folder_id if change_folder else document.folder_id
                ),
                tags=document.tags if canonical_tags is None else canonical_tags,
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

    # -- folders ---------------------------------------------------------

    def list_folders(self, user_id: UserId) -> tuple[DocumentFolder, ...]:
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            return repository.list_folders(user_id)

    def create_folder(
        self,
        user_id: UserId,
        *,
        name: str,
        parent_id: UUID | None = None,
    ) -> DocumentFolder:
        resolved_name = validate_folder_name(name)
        now = self._clock.now_utc()
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            if parent_id is not None:
                self._require_folder(repository, user_id, parent_id)
            siblings = _ordered_siblings(
                repository.list_folders(user_id),
                parent_id,
            )
            position = max(
                (sibling.position for sibling in siblings),
                default=-1,
            ) + 1
            folder = DocumentFolder(
                folder_id=uuid4(),
                user_id=user_id,
                parent_id=parent_id,
                name=resolved_name,
                position=position,
                created_at=now,
                updated_at=now,
            )
            repository.add_folder(folder)
            session.commit()
        return folder

    def update_folder(
        self,
        user_id: UserId,
        folder_id: UUID,
        *,
        name: str | None = None,
        parent_id: UUID | None = None,
        change_parent: bool = False,
        position: int | None = None,
    ) -> DocumentFolder:
        resolved_name = None if name is None else validate_folder_name(name)
        if position is not None and position < 0:
            raise InvalidDocumentFolder("folder position must be non-negative")
        now = self._clock.now_utc()
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            folder = self._require_folder(repository, user_id, folder_id)
            if change_parent:
                if parent_id == folder_id:
                    raise InvalidDocumentFolder(
                        "a folder cannot be its own parent"
                    )
                if parent_id is not None:
                    self._require_folder(repository, user_id, parent_id)
                    all_folders = repository.list_folders(user_id)
                    parent = next(
                        item for item in all_folders if item.folder_id == parent_id
                    )
                    cursor: UUID | None = parent.folder_id
                    while cursor is not None:
                        if cursor == folder_id:
                            raise InvalidDocumentFolder(
                                "a folder cannot move under its own descendant"
                            )
                        current = next(
                            (
                                item
                                for item in all_folders
                                if item.folder_id == cursor
                            ),
                            None,
                        )
                        cursor = None if current is None else current.parent_id
            updated = replace(
                folder,
                name=folder.name if resolved_name is None else resolved_name,
                parent_id=parent_id if change_parent else folder.parent_id,
                updated_at=now,
            )
            if change_parent or position is not None:
                all_folders = repository.list_folders(user_id)
                target_siblings = _ordered_siblings(
                    all_folders,
                    updated.parent_id,
                    exclude=folder_id,
                )
                index = (
                    len(target_siblings)
                    if position is None
                    else min(position, len(target_siblings))
                )
                target_siblings.insert(index, replace(updated, position=index))
                for ordinal, sibling in enumerate(target_siblings):
                    if sibling.folder_id == folder_id:
                        updated = replace(updated, position=ordinal)
                        repository.save_folder(updated)
                    elif sibling.position != ordinal:
                        repository.save_folder(
                            replace(sibling, position=ordinal)
                        )
                if change_parent and folder.parent_id != updated.parent_id:
                    source_siblings = _ordered_siblings(
                        all_folders,
                        folder.parent_id,
                        exclude=folder_id,
                    )
                    for ordinal, sibling in enumerate(source_siblings):
                        if sibling.position != ordinal:
                            repository.save_folder(
                                replace(sibling, position=ordinal)
                            )
            else:
                repository.save_folder(updated)
            session.commit()
        return updated

    def delete_folder(self, user_id: UserId, folder_id: UUID) -> None:
        now = self._clock.now_utc()
        with self._session_factory() as session:
            repository = self._repository_factory(session)
            folder = self._require_folder(repository, user_id, folder_id)
            all_folders = repository.list_folders(user_id)
            remaining_siblings = _ordered_siblings(
                all_folders,
                folder.parent_id,
                exclude=folder_id,
            )
            for ordinal, sibling in enumerate(remaining_siblings):
                if sibling.position != ordinal:
                    repository.save_folder(
                        replace(sibling, position=ordinal)
                    )
            children = _ordered_siblings(all_folders, folder_id)
            next_position = len(remaining_siblings)
            for offset, child in enumerate(children):
                repository.save_folder(
                    replace(
                        child,
                        parent_id=folder.parent_id,
                        position=next_position + offset,
                        updated_at=now,
                    )
                )
            repository.move_documents(
                user_id,
                from_folder_id=folder_id,
                to_folder_id=folder.parent_id,
                updated_at=now,
            )
            repository.delete_folder(user_id, folder_id)
            session.commit()

    def _require_folder(
        self,
        repository: DocumentRepository,
        user_id: UserId,
        folder_id: UUID,
    ) -> DocumentFolder:
        folder = repository.get_folder(user_id, folder_id)
        if folder is None:
            raise DocumentFolderNotFound()
        return folder
