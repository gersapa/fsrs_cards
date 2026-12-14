"""Frozen document domain models.

A document is standalone library content: not a note, not a card, and with no
scheduling state.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .errors import InvalidDocument

TITLE_MAX_LENGTH = 200
BODY_MAX_LENGTH = 200_000


def validate_title(value: str) -> str:
    if len(value) > TITLE_MAX_LENGTH:
        raise InvalidDocument(
            f"document title must be at most {TITLE_MAX_LENGTH} characters"
        )
    return value


def validate_body(value: str) -> str:
    if len(value) > BODY_MAX_LENGTH:
        raise InvalidDocument(
            f"document body must be at most {BODY_MAX_LENGTH} characters"
        )
    return value


@dataclass(frozen=True, slots=True)
class Document:
    document_id: UUID
    user_id: UserId
    title: str
    body: str
    deleted_at: datetime | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DocumentSummary:
    document_id: UUID
    title: str
    created_at: datetime
    updated_at: datetime
