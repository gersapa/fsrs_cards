"""Ports for the documents module."""

from __future__ import annotations

from typing import Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .models import Document, DocumentSummary


class DocumentRepository(Protocol):
    def list_summaries(self, user_id: UserId) -> tuple[DocumentSummary, ...]: ...

    def get(self, user_id: UserId, document_id: UUID) -> Document | None: ...

    def add(self, document: Document) -> None: ...

    def save(self, document: Document) -> None: ...
