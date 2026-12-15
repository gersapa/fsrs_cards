"""Ports for the documents module."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .models import Document, DocumentFolder, DocumentSummary


class DocumentRepository(Protocol):
    def list_summaries(self, user_id: UserId) -> tuple[DocumentSummary, ...]: ...

    def get(self, user_id: UserId, document_id: UUID) -> Document | None: ...

    def add(self, document: Document) -> None: ...

    def save(self, document: Document) -> None: ...

    def list_folders(self, user_id: UserId) -> tuple[DocumentFolder, ...]: ...

    def get_folder(
        self,
        user_id: UserId,
        folder_id: UUID,
    ) -> DocumentFolder | None: ...

    def add_folder(self, folder: DocumentFolder) -> None: ...

    def save_folder(self, folder: DocumentFolder) -> None: ...

    def delete_folder(self, user_id: UserId, folder_id: UUID) -> None: ...

    def move_documents(
        self,
        user_id: UserId,
        *,
        from_folder_id: UUID,
        to_folder_id: UUID | None,
        updated_at: datetime,
    ) -> None: ...
